import type { IncomeType, TaxSettings, Transaction } from '../types';

/** 副業の報酬の源泉徴収率（100万円以下の部分。復興特別所得税を含む） */
export const SIDE_WITHHOLDING_RATE = 0.1021;

/**
 * 報酬から源泉徴収される所得税の目安。
 * 100万円以下は10.21%、100万円を超える部分は20.42%。
 */
export function sideWithholding(gross: number): number {
  if (gross <= 0) return 0;
  const upTo1m = Math.min(gross, 1_000_000);
  const over = Math.max(0, gross - 1_000_000);
  return Math.floor(upTo1m * SIDE_WITHHOLDING_RATE + over * 0.2042);
}

/** 給与明細などの内訳 */
export interface Deductions {
  withholdingTax: number;
  socialInsurance: number;
  residentTax: number;
  otherDeduction: number;
}

/** 手取り ＝ 額面 − 控除の合計 */
export function takeHome(gross: number, d: Partial<Deductions>): number {
  return gross - (d.withholdingTax ?? 0) - (d.socialInsurance ?? 0) - (d.residentTax ?? 0) - (d.otherDeduction ?? 0);
}

/** 給与明細の内訳（社会保険料・住民税）まで入れる種類か */
export const isPayroll = (t?: IncomeType) => t === 'salary' || t === 'bonus';

/** 手取り÷額面の割合の初期値（給与79%・ボーナス80%） */
export const DEFAULT_NET_RATIO = { salary: 0.79, bonus: 0.8 };

/**
 * 給与・ボーナスの額面。入力していればその額、なければ手取り（金額）と割合から見込む（1,000円単位）。
 * 給与・ボーナス以外は金額をそのまま返す。
 */
export function grossOf(t: Transaction, s?: Pick<TaxSettings, 'netRatioSalary' | 'netRatioBonus'>): { gross: number; estimated: boolean } {
  if (t.gross != null) return { gross: t.gross, estimated: false };
  if (t.kind !== 'income' || !isPayroll(t.incomeType)) return { gross: t.amount, estimated: false };
  const ratio = t.incomeType === 'bonus' ? (s?.netRatioBonus || DEFAULT_NET_RATIO.bonus) : (s?.netRatioSalary || DEFAULT_NET_RATIO.salary);
  return { gross: Math.round(t.amount / ratio / 1000) * 1000, estimated: true };
}

/** 額面を入れた記録から、実際の手取り÷額面の割合を計算する（記録が無ければ null） */
export function measuredNetRatio(transactions: Transaction[], type: 'salary' | 'bonus'): number | null {
  const rows = transactions.filter((t) => t.kind === 'income' && t.incomeType === type && t.gross);
  const gross = rows.reduce((a, t) => a + t.gross!, 0);
  const net = rows.reduce((a, t) => a + t.amount, 0);
  return gross > 0 ? Math.round((net / gross) * 1000) / 1000 : null;
}

/** 明細一覧に出す、額面と控除の短い説明 */
export function deductionSummary(t: Transaction, s?: Pick<TaxSettings, 'netRatioSalary' | 'netRatioBonus'>): string {
  if (t.kind !== 'income') return '';
  if (t.gross == null) {
    // 額面の無い給与・ボーナスは、金額を手取りとして額面の目安を出す
    if (!isPayroll(t.incomeType)) return '';
    return `手取り ・ 額面の目安 約¥${grossOf(t, s).gross.toLocaleString()}`;
  }
  const parts = [`額面 ¥${t.gross.toLocaleString()}`];
  if (t.withholdingTax) parts.push(`源泉 ¥${t.withholdingTax.toLocaleString()}`);
  if (t.socialInsurance) parts.push(`社保 ¥${t.socialInsurance.toLocaleString()}`);
  if (t.residentTax) parts.push(`住民税 ¥${t.residentTax.toLocaleString()}`);
  if (t.otherDeduction) parts.push(`その他 ¥${t.otherDeduction.toLocaleString()}`);
  return parts.join(' ・ ');
}

export interface PayrollRow {
  id: string;
  date: string;
  type: 'salary' | 'bonus';
  memo: string;
  /** 差引支給額（手取り） */
  net: number;
  /** 額面（入力した額、または手取りから見込んだ額） */
  gross: number;
  /** 額面を手取りから見込んだか */
  estimated: boolean;
  withholdingTax: number;
  socialInsurance: number;
  residentTax: number;
}

export interface PayrollGroup {
  rows: PayrollRow[];
  net: number;
  gross: number;
  estimated: number;
}

export interface PayrollReport {
  salary: PayrollGroup;
  bonus: PayrollGroup;
  /** 給与＋ボーナスの額面合計 */
  gross: number;
  net: number;
  withholdingTax: number;
  socialInsurance: number;
  residentTax: number;
  /** 給与を記録した月（1〜12） */
  salaryMonths: number[];
  /** 最後に記録した月までで、給与の記録が無い月 */
  missingMonths: number[];
}

/** その年の給与・ボーナスを1件ずつ（日付順）と、種類ごと・全体の合計 */
export function payrollReport(transactions: Transaction[], year: number, s?: Pick<TaxSettings, 'netRatioSalary' | 'netRatioBonus'>): PayrollReport {
  const rows: PayrollRow[] = transactions
    .filter((t) => t.kind === 'income' && isPayroll(t.incomeType) && t.date.startsWith(`${year}-`))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((t) => {
      const g = grossOf(t, s);
      return {
        id: t.id,
        date: t.date,
        type: t.incomeType as 'salary' | 'bonus',
        memo: t.memo,
        net: t.amount,
        gross: g.gross,
        estimated: g.estimated,
        withholdingTax: t.withholdingTax ?? 0,
        socialInsurance: t.socialInsurance ?? 0,
        residentTax: t.residentTax ?? 0,
      };
    });
  const group = (type: 'salary' | 'bonus'): PayrollGroup => {
    const r = rows.filter((x) => x.type === type);
    return {
      rows: r,
      net: r.reduce((a, x) => a + x.net, 0),
      gross: r.reduce((a, x) => a + x.gross, 0),
      estimated: r.filter((x) => x.estimated).length,
    };
  };
  const salary = group('salary');
  const bonus = group('bonus');
  const salaryMonths = [...new Set(salary.rows.map((r) => Number(r.date.slice(5, 7))))].sort((a, b) => a - b);
  const last = salaryMonths.length ? salaryMonths[salaryMonths.length - 1] : 0;
  const missingMonths = Array.from({ length: last }, (_, i) => i + 1).filter((m) => !salaryMonths.includes(m));
  const sum = (k: 'withholdingTax' | 'socialInsurance' | 'residentTax') => rows.reduce((a, x) => a + x[k], 0);
  return {
    salary,
    bonus,
    gross: salary.gross + bonus.gross,
    net: salary.net + bonus.net,
    withholdingTax: sum('withholdingTax'),
    socialInsurance: sum('socialInsurance'),
    residentTax: sum('residentTax'),
    salaryMonths,
    missingMonths,
  };
}
