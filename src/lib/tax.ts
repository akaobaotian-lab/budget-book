import type { TaxSettings, Transaction } from '../types';
import { grossOf } from './payslip';

/**
 * 税金の概算計算（日本の所得税・住民税）。
 * あくまで目安。給与所得控除・基礎控除は年分ごとの制度に合わせている
 * （令和7年分：2025年、令和8・9年分：2026・2027年の特例、令和10年分以後）。
 */

/** 給与所得控除の最低額（年分ごと） */
function minSalaryDeduction(year: number): number {
  if (year >= 2028) return 690_000;
  if (year >= 2026) return 740_000;
  if (year === 2025) return 650_000;
  return 550_000;
}

/** 給与所得控除 */
export function salaryDeduction(annual: number, year = 2026): number {
  if (annual <= 0) return 0;
  let d: number;
  if (annual <= 3_600_000) d = annual * 0.3 + 80_000;
  else if (annual <= 6_600_000) d = annual * 0.2 + 440_000;
  else if (annual <= 8_500_000) d = annual * 0.1 + 1_100_000;
  else d = 1_950_000;
  return Math.min(annual, Math.max(minSalaryDeduction(year), Math.floor(d)));
}

/**
 * 給与所得の金額（給与の収入金額 − 給与所得控除）。
 * 年末調整の表と同じく、660万円未満は4,000円未満を切り捨てた収入で計算する。
 */
export function salaryIncomeAmount(annual: number, year = 2026): number {
  if (annual <= 0) return 0;
  const min = minSalaryDeduction(year);
  // 最低額が適用される範囲（30%＋8万円が最低額に届くまで）
  const minRange = (min - 80_000) / 0.3;
  if (annual <= minRange) return Math.max(0, annual - min);
  if (annual < 6_600_000) {
    const a = Math.floor(annual / 4_000) * 4_000;
    if (a <= 3_600_000) return Math.floor(a * 0.7 - 80_000);
    return Math.floor(a * 0.8 - 440_000);
  }
  return Math.max(0, annual - salaryDeduction(annual, year));
}

/** 所得税の基礎控除（年分ごと） */
export function basicDeductionIncomeTax(totalIncome: number, year = 2026): number {
  if (totalIncome > 25_000_000) return 0;
  if (totalIncome > 24_500_000) return 160_000;
  if (totalIncome > 24_000_000) return 320_000;
  if (totalIncome > 23_500_000) return 480_000;
  if (year >= 2026) {
    // 令和8・9年分は489万円以下104万円・655万円以下67万円の特例（令和10年分以後は62万円）
    if (year <= 2027 && totalIncome <= 4_890_000) return 1_040_000;
    if (year <= 2027 && totalIncome <= 6_550_000) return 670_000;
    return 620_000;
  }
  if (year === 2025) {
    if (totalIncome <= 1_320_000) return 950_000;
    if (totalIncome <= 3_360_000) return 880_000;
    if (totalIncome <= 4_890_000) return 680_000;
    if (totalIncome <= 6_550_000) return 630_000;
    return 580_000;
  }
  return 480_000;
}

/** 住民税の基礎控除 */
export function basicDeductionResidentTax(totalIncome: number): number {
  if (totalIncome <= 24_000_000) return 430_000;
  if (totalIncome <= 24_500_000) return 290_000;
  if (totalIncome <= 25_000_000) return 150_000;
  return 0;
}

const BRACKETS: [number, number, number][] = [
  // [上限, 税率, 控除額]
  [1_949_000, 0.05, 0],
  [3_299_000, 0.1, 97_500],
  [6_949_000, 0.2, 427_500],
  [8_999_000, 0.23, 636_000],
  [17_999_000, 0.33, 1_536_000],
  [39_999_000, 0.4, 2_796_000],
  [Infinity, 0.45, 4_796_000],
];

/** 課税所得に対する所得税（復興特別所得税 2.1% 込み） */
export function incomeTax(taxable: number): number {
  const t = Math.floor(Math.max(0, taxable) / 1000) * 1000;
  if (t <= 0) return 0;
  const [, rate, ded] = BRACKETS.find(([max]) => t <= max)!;
  return Math.floor((t * rate - ded) * 1.021);
}

/** 給与所得者の副業などが申告不要になる上限（給与以外の所得の合計） */
export const SIDE_INCOME_THRESHOLD = 200_000;
/** 一時所得の特別控除 */
export const TEMPORARY_INCOME_DEDUCTION = 500_000;
/** 住民税の所得割率 */
export const RESIDENT_TAX_RATE = 0.1;

/** 給与・ボーナスの記録（給与明細の内訳を入れたもの）の年間合計 */
export interface PayrollTotals {
  /** 額面（額面を入れていない明細は手取りから見込んだ額） */
  gross: number;
  /** そのうち手取りから見込んだ額面の件数 */
  estimated: number;
  /** 源泉徴収された所得税 */
  withheld: number;
  socialInsurance: number;
  residentTax: number;
  /** 額面を入力した明細の件数 */
  detailed: number;
  count: number;
}

export interface TaxEstimate {
  year: number;
  /** 副業収入（額面） */
  sideRevenue: number;
  /** 副業の報酬から源泉徴収された所得税 */
  sideWithheld: number;
  /**
   * 確定申告で納める所得税の見込み（副業・競馬の所得税 − 副業で源泉徴収済みの額）。
   * マイナスなら還付の見込み
   */
  incomeTaxBalance: number;
  /** 申告不要（20万円以下）でも、申告すれば戻ってくる可能性がある源泉徴収税額 */
  refundIfFiling: number;
  payroll: PayrollTotals;
  /** 副業経費 */
  sideExpenses: number;
  /** 雑所得（副業収入 − 経費） */
  sideIncome: number;
  /** 競馬：購入額合計 */
  keibaPurchase: number;
  /** 競馬：払戻合計 */
  keibaPayout: number;
  /** 競馬：的中馬券の購入額合計（一時所得の経費） */
  keibaHitCost: number;
  /** 一時所得（特別控除50万円後） */
  temporaryIncome: number;
  /** 課税対象となる一時所得（1/2） */
  temporaryTaxable: number;
  /** 給与以外の所得合計（20万円判定に使用） */
  otherIncomeTotal: number;
  /** 給与所得者で20万円以下 → 所得税の確定申告不要 */
  filingExempt: boolean;
  /** あといくらで申告ラインか（超えていれば 0） */
  remainingToThreshold: number;
  /** 副業・競馬によって増える所得税 */
  incomeTax: number;
  /** 副業・競馬によって増える住民税 */
  residentTax: number;
  total: number;
  /** 税金が発生しているか（所得税または住民税） */
  taxOccurred: boolean;
}

export function estimateTax(transactions: Transaction[], year: number, s: TaxSettings): TaxEstimate {
  const inYear = transactions.filter((t) => t.date.startsWith(`${year}-`));
  const sum = (arr: number[]) => arr.reduce((a, b) => a + b, 0);

  const side = inYear.filter((t) => t.kind === 'income' && t.incomeType === 'side');
  // 額面を入力していれば額面、なければ記録した金額
  const sideRevenue = sum(side.map((t) => t.gross ?? t.amount));
  const sideWithheld = sum(side.map((t) => t.withholdingTax ?? 0));
  const sideExpenses = sum(inYear.filter((t) => t.kind === 'expense' && t.sideExpense).map((t) => t.amount));
  const sideIncome = Math.max(0, sideRevenue - sideExpenses);

  const keiba = inYear.filter((t) => t.kind === 'keiba');
  const keibaPurchase = sum(keiba.map((t) => t.amount));
  const keibaPayout = sum(keiba.map((t) => t.payout ?? 0));
  // 的中馬券の購入額が未入力の払戻は、購入額全額を経費とみなさず 0 として扱う（保守的な概算）
  const keibaHitCost = sum(keiba.filter((t) => (t.payout ?? 0) > 0).map((t) => t.hitCost ?? 0));
  const temporaryIncome = Math.max(0, keibaPayout - keibaHitCost - TEMPORARY_INCOME_DEDUCTION);
  const temporaryTaxable = Math.floor(temporaryIncome / 2);

  const otherIncomeTotal = sideIncome + temporaryTaxable;
  const filingExempt = s.salaried && otherIncomeTotal <= SIDE_INCOME_THRESHOLD;
  const remainingToThreshold = s.salaried ? Math.max(0, SIDE_INCOME_THRESHOLD - otherIncomeTotal + 1) : 0;

  // 本業の課税所得
  const salaryIncome = s.salaried ? salaryIncomeAmount(s.salaryAnnual, year) : 0;
  const social = s.salaried ? s.salaryAnnual * s.socialInsuranceRate : 0;
  const baseTotal = salaryIncome;
  const withTotal = salaryIncome + otherIncomeTotal;

  const taxableIT = (total: number) =>
    total - social - s.otherDeductions - basicDeductionIncomeTax(total, year);
  const taxableRT = (total: number) =>
    total - social - s.otherDeductions - basicDeductionResidentTax(total);

  // 副業・競馬によって増える所得税（申告した場合）
  const itIfFiled = Math.max(0, incomeTax(taxableIT(withTotal)) - incomeTax(taxableIT(baseTotal)));
  const it = filingExempt ? 0 : itIfFiled;
  const rt = Math.max(
    0,
    Math.floor(Math.max(0, taxableRT(withTotal)) * RESIDENT_TAX_RATE) -
      Math.floor(Math.max(0, taxableRT(baseTotal)) * RESIDENT_TAX_RATE),
  );

  const payrollTx = inYear.filter((t) => t.kind === 'income' && (t.incomeType === 'salary' || t.incomeType === 'bonus'));
  const payroll: PayrollTotals = {
    gross: sum(payrollTx.map((t) => grossOf(t, s).gross)),
    estimated: payrollTx.filter((t) => grossOf(t, s).estimated).length,
    withheld: sum(payrollTx.map((t) => t.withholdingTax ?? 0)),
    socialInsurance: sum(payrollTx.map((t) => t.socialInsurance ?? 0)),
    residentTax: sum(payrollTx.map((t) => t.residentTax ?? 0)),
    detailed: payrollTx.filter((t) => t.gross != null).length,
    count: payrollTx.length,
  };

  return {
    year,
    sideRevenue,
    sideWithheld,
    incomeTaxBalance: filingExempt ? 0 : it - sideWithheld,
    refundIfFiling: filingExempt ? Math.max(0, sideWithheld - itIfFiled) : 0,
    payroll,
    sideExpenses,
    sideIncome,
    keibaPurchase,
    keibaPayout,
    keibaHitCost,
    temporaryIncome,
    temporaryTaxable,
    otherIncomeTotal,
    filingExempt,
    remainingToThreshold,
    incomeTax: it,
    residentTax: rt,
    total: it + rt,
    taxOccurred: it + rt > 0,
  };
}
