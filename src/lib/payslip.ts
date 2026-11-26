import type { IncomeType, Transaction } from '../types';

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

/** 明細一覧に出す、額面と控除の短い説明 */
export function deductionSummary(t: Transaction): string {
  if (t.kind !== 'income' || t.gross == null) return '';
  const parts = [`額面 ¥${t.gross.toLocaleString()}`];
  if (t.withholdingTax) parts.push(`源泉 ¥${t.withholdingTax.toLocaleString()}`);
  if (t.socialInsurance) parts.push(`社保 ¥${t.socialInsurance.toLocaleString()}`);
  if (t.residentTax) parts.push(`住民税 ¥${t.residentTax.toLocaleString()}`);
  if (t.otherDeduction) parts.push(`その他 ¥${t.otherDeduction.toLocaleString()}`);
  return parts.join(' ・ ');
}
