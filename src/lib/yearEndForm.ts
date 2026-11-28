import type { TaxSettings, Transaction } from '../types';
import { basicDeductionIncomeTax, estimateTax, salaryIncomeAmount } from './tax';
import { grossOf } from './payslip';

/**
 * 年末調整の「給与所得者の基礎控除申告書」に書く数字を、家計簿の記録から計算する。
 * 書類の「あなたの本年中の合計所得金額の見積額の計算」と「控除額の計算」の欄に対応。
 */

export interface BasicDeductionRow {
  /** 書類の行の表示（「489万円以下」など） */
  label: string;
  /** この行の上限（合計所得金額） */
  max: number;
  deduction: number;
  /** 区分Ⅰ（配偶者控除等申告書で使う）。1,000万円超は無し */
  kubun: 'A' | 'B' | 'C' | null;
}

/** 令和8・9年分の書類の「控除額の計算」の表 */
export const BASIC_DEDUCTION_ROWS_2026: BasicDeductionRow[] = [
  { label: '489万円以下', max: 4_890_000, deduction: 1_040_000, kubun: 'A' },
  { label: '489万円超 655万円以下', max: 6_550_000, deduction: 670_000, kubun: 'A' },
  { label: '655万円超 900万円以下', max: 9_000_000, deduction: 620_000, kubun: 'A' },
  { label: '900万円超 950万円以下', max: 9_500_000, deduction: 620_000, kubun: 'B' },
  { label: '950万円超 1,000万円以下', max: 10_000_000, deduction: 620_000, kubun: 'C' },
  { label: '1,000万円超 2,350万円以下', max: 23_500_000, deduction: 620_000, kubun: null },
  { label: '2,350万円超 2,400万円以下', max: 24_000_000, deduction: 480_000, kubun: null },
  { label: '2,400万円超 2,450万円以下', max: 24_500_000, deduction: 320_000, kubun: null },
  { label: '2,450万円超 2,500万円以下', max: 25_000_000, deduction: 160_000, kubun: null },
];

export interface BasicDeductionForm {
  year: number;
  /** (1) 給与所得：収入金額（給与・ボーナスの年間の額面の見込み） */
  salaryRevenue: number;
  /** (1) 給与所得：所得金額 */
  salaryIncome: number;
  /** (2) 給与所得以外の所得の合計額 */
  otherIncome: number;
  /** (2) の内訳：副業（雑所得） */
  sideIncome: number;
  /** (2) の内訳：競馬（一時所得の 1/2） */
  temporaryHalf: number;
  /** 合計所得金額の見積額（(1)＋(2)） */
  totalIncome: number;
  /** チェックを付ける行（2,500万円超は null） */
  row: BasicDeductionRow | null;
  /** 区分Ⅰ */
  kubun: 'A' | 'B' | 'C' | null;
  /** 基礎控除の額 */
  basicDeduction: number;
}

/**
 * @param salaryRevenue 今年の給与・ボーナスの額面の見込み（12月分・冬のボーナスまで含めた1年分）
 */
export function basicDeductionForm(transactions: Transaction[], year: number, s: TaxSettings, salaryRevenue: number): BasicDeductionForm {
  const est = estimateTax(transactions, year, s);
  const salaryIncome = salaryIncomeAmount(salaryRevenue, year);
  // 合計所得金額に入る一時所得は、特別控除50万円を引いた後の1/2
  const otherIncome = est.sideIncome + est.temporaryTaxable;
  const totalIncome = salaryIncome + otherIncome;
  const row = year >= 2026 && year <= 2027 ? (BASIC_DEDUCTION_ROWS_2026.find((r) => totalIncome <= r.max) ?? null) : null;
  return {
    year,
    salaryRevenue,
    salaryIncome,
    otherIncome,
    sideIncome: est.sideIncome,
    temporaryHalf: est.temporaryTaxable,
    totalIncome,
    row,
    kubun: totalIncome <= 9_000_000 ? 'A' : totalIncome <= 9_500_000 ? 'B' : totalIncome <= 10_000_000 ? 'C' : null,
    basicDeduction: basicDeductionIncomeTax(totalIncome, year),
  };
}

/**
 * 今年の給与・ボーナスの額面の見込み。
 * 記録がある月の平均で残りの月を補う（ボーナスは記録した分だけ）。記録が無ければ設定の年収。
 */
export function projectSalaryRevenue(transactions: Transaction[], year: number, s: TaxSettings, today: string): {
  amount: number;
  recorded: number;
  months: number;
  fromRecords: boolean;
} {
  const inYear = transactions.filter(
    (t) => t.kind === 'income' && (t.incomeType === 'salary' || t.incomeType === 'bonus') && t.date.startsWith(`${year}-`),
  );
  // 額面を入れていない明細は手取りから額面を見込む
  const recorded = inYear.reduce((a, t) => a + grossOf(t, s).gross, 0);
  const salaryMonths = new Set(inYear.filter((t) => t.incomeType === 'salary').map((t) => t.date.slice(0, 7)));
  const months = salaryMonths.size;
  if (months === 0) return { amount: s.salaryAnnual, recorded, months, fromRecords: false };
  const salaryOnly = inYear.filter((t) => t.incomeType === 'salary').reduce((a, t) => a + grossOf(t, s).gross, 0);
  // その年が終わっていなければ、最後に記録した月より後の月を平均月給で見込む
  const finished = Number(today.slice(0, 4)) > year;
  const lastRecorded = Math.max(...[...salaryMonths].map((m) => Number(m.slice(5, 7))));
  const remaining = finished ? 0 : 12 - lastRecorded;
  return { amount: Math.round(recorded + (salaryOnly / months) * remaining), recorded, months, fromRecords: true };
}
