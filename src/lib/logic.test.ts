import { describe, expect, it } from 'vitest';
import { parseJapaneseNumber, extractYenAmounts } from './japaneseNumber';
import { parseVoiceText } from './voiceParser';
import { parseReceiptText } from './receiptParser';
import { parseCardMail } from './cardMailParser';
import { estimateTax, incomeTax } from './tax';
import { generateRecurring } from './recurring';
import { dailyBreakdown, lendingByPerson, summarizeMonth } from './summary';
import type { Recurring, TaxSettings, Transaction } from '../types';

const tx = (p: Partial<Transaction>): Transaction => ({
  id: Math.random().toString(), date: '2026-10-01', kind: 'expense', amount: 0, memo: '', source: 'manual', createdAt: 0, ...p,
});

describe('parseJapaneseNumber', () => {
  it.each([
    ['2500', 2500], ['3,500', 3500], ['１２００', 1200], ['1万2000', 12000], ['二千五百', 2500],
    ['1.5万', 15000], ['十二', 12], ['3万', 30000], ['2千5百', 2500], ['千', 1000],
  ])('%s → %d', (s, n) => expect(parseJapaneseNumber(s)).toBe(n));
  it('extracts yen amounts', () => {
    expect(extractYenAmounts('ランチ1200円とコーヒー¥450').map((a) => a.value)).toEqual([1200, 450]);
  });
});

describe('parseVoiceText', () => {
  const base = '2026-10-25';
  it('expense with category and date', () => {
    const r = parseVoiceText('昨日スーパーで食費2500円', base);
    expect(r).toMatchObject({ kind: 'expense', date: '2026-10-24', amount: 2500, category: '食費', group: 'living' });
  });
  it('personal shopping', () => {
    const r = parseVoiceText('自分の買い物 ユニクロ 3990円', base);
    expect(r).toMatchObject({ kind: 'expense', amount: 3990, group: 'personal', category: '衣服・美容' });
  });
  it('lending', () => {
    expect(parseVoiceText('田中さんに5000円貸した', base)).toMatchObject({ kind: 'lend', amount: 5000, person: '田中', memo: '' });
    expect(parseVoiceText('10月3日 居酒屋で佐藤くんに1万円貸した', base)).toMatchObject({ kind: 'lend', date: '2026-10-03', amount: 10000, person: '佐藤', memo: '居酒屋' });
  });
  it('repayment', () => {
    expect(parseVoiceText('田中さんから3000円返してもらった', base)).toMatchObject({ kind: 'repay', amount: 3000, person: '田中' });
  });
  it('keiba', () => {
    expect(parseVoiceText('競馬で3000円買って払い戻し1万2000円', base)).toMatchObject({ kind: 'keiba', amount: 3000, payout: 12000 });
  });
  it('side income', () => {
    expect(parseVoiceText('副業の報酬5万円入金', base)).toMatchObject({ kind: 'income', incomeType: 'side', amount: 50000 });
  });
});

describe('parseReceiptText', () => {
  it('finds store, date and total', () => {
    const text = `ファミリーマート 渋谷店
TEL 03-1234-5678
2026年10月20日(火) 12:34
おにぎり ¥150
お茶 ¥128
小計 ¥278
(内消費税等 ¥22)
合計 ¥300
お預り ¥1,000
お釣 ¥700`;
    expect(parseReceiptText(text)).toEqual({ store: 'ファミリーマート渋谷店', date: '2026-10-20', amount: 300, category: '食費' });
  });
  it('removes OCR spaces between Japanese characters', () => {
    expect(parseReceiptText('ロー ソン 新宿 店\n合計 ¥278').store).toBe('ローソン新宿店');
  });
  it('handles era dates and next-line totals', () => {
    const r = parseReceiptText('スーパーライフ\nR8.10.5\n合 計\n1,234円');
    expect(r.date).toBe('2026-10-05');
    expect(r.amount).toBe(1234);
  });
});

describe('parseCardMail', () => {
  it('Rakuten style with multiple usages', () => {
    const body = `楽天カードをご利用いただきありがとうございます。
■利用日: 2026/10/20
■利用先: AMAZON.CO.JP
■利用者: 本人
■支払方法: 1回
■利用金額: 1,980 円
■支払月: 2026/11

■利用日: 2026/10/21
■利用先: セブン－イレブン
■利用者: 本人
■支払方法: 1回
■利用金額: 540 円`;
    const r = parseCardMail(body, 'info@mail.rakuten-card.co.jp', 'カード利用のお知らせ', '2026-10-22');
    expect(r).toEqual([
      { date: '2026-10-20', amount: 1980, merchant: 'AMAZON.CO.JP', card: '楽天カード' },
      { date: '2026-10-21', amount: 540, merchant: 'セブン－イレブン', card: '楽天カード' },
    ]);
  });
  it('SMBC style', () => {
    const body = `ご利用カード：三井住友カード
ご利用日時：2026/10/18 19:22
ご利用場所：スターバックス
ご利用取引：買物
ご利用金額：650円`;
    expect(parseCardMail(body, 'statement@vpass.ne.jp', 'ご利用のお知らせ', '2026-10-18')).toEqual([
      { date: '2026-10-18', amount: 650, merchant: 'スターバックス', card: '三井住友カード', detail: '買物' },
    ]);
  });
  it('reads ご利用内容 even before the merchant line', () => {
    const body = `ご利用日：2026/10/19
ご利用内容：買物
ご利用先：セブン－イレブン
ご利用金額：420円`;
    expect(parseCardMail(body, 'info@example-card.jp', 'ご利用のお知らせ', '2026-10-19')).toEqual([
      { date: '2026-10-19', amount: 420, merchant: 'セブン－イレブン', card: 'クレジットカード', detail: '買物' },
    ]);
  });
  it('JCB style with value on next line', () => {
    const body = `【ご利用日時(日本時間)】
2026/10/17 10:00
【ご利用金額】 3,300円
【ご利用先】 ENEOS`;
    expect(parseCardMail(body, 'mail@qa.jcb.co.jp', 'JCBカード／ショッピングご利用のお知らせ', '2026-10-17')).toEqual([
      { date: '2026-10-17', amount: 3300, merchant: 'ENEOS', card: 'JCB' },
    ]);
  });
});

describe('tax', () => {
  const s: TaxSettings = { salaried: true, salaryAnnual: 4_000_000, socialInsuranceRate: 0.15, otherDeductions: 0, netRatioSalary: 0.79, netRatioBonus: 0.8 };
  it('income tax brackets', () => {
    expect(incomeTax(1_000_000)).toBe(Math.floor(50_000 * 1.021));
    expect(incomeTax(3_000_000)).toBe(Math.floor((300_000 - 97_500) * 1.021));
  });
  it('side income under 200k: no income tax, resident tax only', () => {
    const r = estimateTax([tx({ kind: 'income', incomeType: 'side', amount: 150_000, date: '2026-05-01' })], 2026, s);
    expect(r.filingExempt).toBe(true);
    expect(r.incomeTax).toBe(0);
    expect(r.residentTax).toBe(15_000);
    expect(r.remainingToThreshold).toBe(50_001);
  });
  it('side income over 200k triggers income tax', () => {
    const r = estimateTax([
      tx({ kind: 'income', incomeType: 'side', amount: 400_000, date: '2026-05-01' }),
      tx({ kind: 'expense', sideExpense: true, amount: 100_000, date: '2026-05-02' }),
    ], 2026, s);
    expect(r.sideIncome).toBe(300_000);
    expect(r.filingExempt).toBe(false);
    expect(r.incomeTax).toBeGreaterThan(0);
    expect(r.residentTax).toBe(30_000);
  });
  it('keiba temporary income', () => {
    const r = estimateTax([tx({ kind: 'keiba', amount: 10_000, payout: 1_500_000, hitCost: 100_000, date: '2026-06-01' })], 2026, s);
    expect(r.temporaryIncome).toBe(900_000);
    expect(r.temporaryTaxable).toBe(450_000);
    expect(r.incomeTax).toBeGreaterThan(0);
  });
});

describe('generateRecurring', () => {
  const r: Recurring = { id: 'r1', name: '家賃', amount: 80000, day: 31, kind: 'expense', group: 'living', category: '住居', active: true, startMonth: '2026-08' };
  it('fills each month up to today, clamped to month end', () => {
    const { transactions, recurring } = generateRecurring([r], '2026-10-25');
    expect(transactions.map((t) => t.date)).toEqual(['2026-08-31', '2026-09-30']);
    expect(recurring[0].lastGenerated).toBe('2026-09');
    const again = generateRecurring(recurring, '2026-10-31');
    expect(again.transactions.map((t) => t.date)).toEqual(['2026-10-31']);
  });
  it('skips inactive', () => {
    expect(generateRecurring([{ ...r, active: false }], '2026-10-25').transactions).toHaveLength(0);
  });
});

describe('summary', () => {
  const txs = [
    tx({ kind: 'expense', group: 'living', amount: 1000, date: '2026-10-02' }),
    tx({ kind: 'expense', group: 'personal', amount: 500, date: '2026-10-02' }),
    tx({ kind: 'lend', person: '田中', amount: 3000, date: '2026-10-03' }),
    tx({ kind: 'repay', person: '田中', amount: 1000, date: '2026-10-10' }),
    tx({ kind: 'keiba', amount: 2000, payout: 5000, date: '2026-10-11' }),
  ];
  it('month totals include lending and keiba purchase', () => {
    const s = summarizeMonth(txs, '2026-10');
    expect(s.totalOut).toBe(6500);
    // 入ってきたお金 = 返済 1000 + 競馬の払戻 5000
    expect(s.totalIn).toBe(6000);
    expect(s.balance).toBe(s.totalIn - s.totalOut);
  });
  it('daily includes lending', () => {
    expect(dailyBreakdown(txs, '2026-10')[2].lend).toBe(3000);
  });
  it('outstanding per person', () => {
    expect(lendingByPerson(txs)[0]).toMatchObject({ person: '田中', lent: 3000, repaid: 1000, outstanding: 2000 });
  });
});

import { parseSharedText } from './shareParser';

describe('parseSharedText', () => {
  it('reads a shared card notification', () => {
    const text = `【楽天カード】カード利用のお知らせ
■利用日: 2026/10/24
■利用先: ローソン
■利用金額: 648 円`;
    expect(parseSharedText(text, '2026-10-25')).toMatchObject({ kind: 'expense', date: '2026-10-24', amount: 648, memo: 'ローソン', category: '食費', group: 'living' });
  });
  it('reads a one-line card push notification', () => {
    expect(parseSharedText('三井住友カード ご利用のお知らせ ご利用金額：1,280円 ご利用先：スターバックス', '2026-10-25')).toMatchObject({ kind: 'expense', amount: 1280, memo: 'スターバックス', category: '外食' });
    expect(parseSharedText('【楽天カード】カード利用のお知らせ ■利用日: 2026/10/24 ■利用先: ローソン ■利用金額: 648 円', '2026-10-25')).toMatchObject({ date: '2026-10-24', amount: 648, memo: 'ローソン' });
  });
  it('falls back to the voice-style parser', () => {
    expect(parseSharedText('昨日 田中さんに 2000円 貸した', '2026-10-25')).toMatchObject({ kind: 'lend', date: '2026-10-24', amount: 2000, person: '田中' });
  });
});

import { deductionSummary, sideWithholding, takeHome } from './payslip';

describe('源泉徴収・控除', () => {
  const s: TaxSettings = { salaried: true, salaryAnnual: 4_000_000, socialInsuranceRate: 0.15, otherDeductions: 0, netRatioSalary: 0.79, netRatioBonus: 0.8 };

  it('computes take-home pay and side-job withholding', () => {
    expect(takeHome(300_000, { withholdingTax: 7_000, socialInsurance: 45_000, residentTax: 15_000, otherDeduction: 3_000 })).toBe(230_000);
    expect(sideWithholding(100_000)).toBe(10_210);
    // 100万円を超える部分は20.42%
    expect(sideWithholding(1_100_000)).toBe(102_100 + 20_420);
  });

  it('uses the gross amount for side income and credits the withholding', () => {
    const r = estimateTax([
      tx({ kind: 'income', incomeType: 'side', amount: 448_950, gross: 500_000, withholdingTax: 51_050, date: '2026-06-01' }),
    ], 2026, s);
    expect(r.sideRevenue).toBe(500_000);
    expect(r.sideWithheld).toBe(51_050);
    expect(r.filingExempt).toBe(false);
    expect(r.incomeTaxBalance).toBe(r.incomeTax - 51_050);
  });

  it('shows a possible refund when filing is not required', () => {
    const r = estimateTax([
      tx({ kind: 'income', incomeType: 'side', amount: 89_790, gross: 100_000, withholdingTax: 10_210, date: '2026-06-01' }),
    ], 2026, s);
    expect(r.filingExempt).toBe(true);
    expect(r.incomeTax).toBe(0);
    // 年収400万円（所得税率10%）で10万円の所得 → 所得税は約1万円なので、源泉10,210円のうち一部が戻る見込み
    expect(r.refundIfFiling).toBeGreaterThan(0);
    expect(r.refundIfFiling).toBeLessThan(10_210);
  });

  it('totals salary and bonus records', () => {
    const r = estimateTax([
      tx({ kind: 'income', incomeType: 'salary', amount: 230_000, gross: 300_000, withholdingTax: 7_000, socialInsurance: 45_000, residentTax: 15_000, otherDeduction: 3_000, date: '2026-05-25' }),
      tx({ kind: 'income', incomeType: 'bonus', amount: 400_000, gross: 500_000, withholdingTax: 25_000, socialInsurance: 75_000, date: '2026-06-30' }),
      tx({ kind: 'income', incomeType: 'salary', amount: 250_000, date: '2026-04-25' }),
    ], 2026, s);
    // 額面の無い給与25万円（手取り）は 25万÷0.79 ≒ 31.6万円 と見込む
    expect(r.payroll).toEqual({ gross: 1_116_000, estimated: 1, withheld: 32_000, socialInsurance: 120_000, residentTax: 15_000, detailed: 2, count: 3 });
  });

  it('describes the deductions in the list', () => {
    expect(deductionSummary(tx({ kind: 'income', incomeType: 'side', amount: 89_790, gross: 100_000, withholdingTax: 10_210 }))).toBe('額面 ¥100,000 ・ 源泉 ¥10,210');
    expect(deductionSummary(tx({ kind: 'income', amount: 1 }))).toBe('');
  });

  it('voice input recognizes a bonus', () => {
    expect(parseVoiceText('ボーナス50万円入った', '2026-06-30')).toMatchObject({ kind: 'income', incomeType: 'bonus', amount: 500_000 });
    expect(parseVoiceText('給料28万円', '2026-06-25')).toMatchObject({ kind: 'income', incomeType: 'salary', amount: 280_000 });
  });
});

import { salaryDeduction, salaryIncomeAmount, basicDeductionIncomeTax } from './tax';
import { basicDeductionForm, projectSalaryRevenue } from './yearEndForm';

describe('年末調整（令和8年分）', () => {
  const s: TaxSettings = { salaried: true, salaryAnnual: 5_000_000, socialInsuranceRate: 0.15, otherDeductions: 0, netRatioSalary: 0.79, netRatioBonus: 0.8 };

  it('uses the 2026 salary deduction and basic deduction tables', () => {
    expect(salaryDeduction(1_500_000, 2026)).toBe(740_000);
    expect(salaryDeduction(1_500_000, 2025)).toBe(650_000);
    // 年収500万円 → 給与所得356万円（4,000円未満切り捨ての計算）
    expect(salaryIncomeAmount(5_000_000, 2026)).toBe(3_560_000);
    expect(salaryIncomeAmount(5_001_999, 2026)).toBe(3_560_000);
    // 最低額74万円が使われる範囲（220万円以下）
    expect(salaryIncomeAmount(2_000_000, 2026)).toBe(1_260_000);
    expect(salaryIncomeAmount(2_200_000, 2026)).toBe(1_460_000);
    expect(salaryIncomeAmount(9_000_000, 2026)).toBe(7_050_000);
    expect(basicDeductionIncomeTax(4_890_000, 2026)).toBe(1_040_000);
    expect(basicDeductionIncomeTax(4_890_001, 2026)).toBe(670_000);
    expect(basicDeductionIncomeTax(7_000_000, 2026)).toBe(620_000);
    expect(basicDeductionIncomeTax(4_000_000, 2028)).toBe(620_000);
    expect(basicDeductionIncomeTax(3_000_000, 2025)).toBe(880_000);
  });

  it('fills the basic deduction form from the records', () => {
    const f = basicDeductionForm([
      tx({ kind: 'income', incomeType: 'side', amount: 269_370, gross: 300_000, withholdingTax: 30_630, date: '2026-06-01' }),
      tx({ kind: 'expense', sideExpense: true, amount: 50_000, date: '2026-06-02' }),
      tx({ kind: 'keiba', amount: 10_000, payout: 1_200_000, hitCost: 100_000, date: '2026-05-01' }),
    ], 2026, s, 5_000_000);
    expect(f).toMatchObject({
      salaryRevenue: 5_000_000,
      salaryIncome: 3_560_000,
      sideIncome: 250_000,
      // (120万 − 10万 − 50万) × 1/2
      temporaryHalf: 300_000,
      otherIncome: 550_000,
      totalIncome: 4_110_000,
      kubun: 'A',
      basicDeduction: 1_040_000,
    });
    expect(f.row?.label).toBe('489万円以下');
  });

  it('projects the yearly salary from the months recorded so far', () => {
    const txs = [
      ...Array.from({ length: 10 }, (_, i) => tx({ kind: 'income', incomeType: 'salary', amount: 230_000, gross: 300_000, date: `2026-${String(i + 1).padStart(2, '0')}-25` })),
      tx({ kind: 'income', incomeType: 'bonus', amount: 400_000, gross: 500_000, date: '2026-06-30' }),
    ];
    // 1〜10月の給与300万＋ボーナス50万 ＋ 11・12月の見込み60万
    expect(projectSalaryRevenue(txs, 2026, s, '2026-11-28')).toEqual({ amount: 4_100_000, recorded: 3_500_000, months: 10, fromRecords: true });
    expect(projectSalaryRevenue([], 2026, s, '2026-11-28')).toMatchObject({ amount: 5_000_000, fromRecords: false });
  });
});

import { grossOf, measuredNetRatio } from './payslip';

describe('手取りから額面を見込む', () => {
  const ratios = { netRatioSalary: 0.79, netRatioBonus: 0.8 };
  it('estimates gross pay from take-home pay', () => {
    expect(grossOf(tx({ kind: 'income', incomeType: 'salary', amount: 230_000 }), ratios)).toEqual({ gross: 291_000, estimated: true });
    expect(grossOf(tx({ kind: 'income', incomeType: 'bonus', amount: 320_000 }), ratios)).toEqual({ gross: 400_000, estimated: true });
    expect(grossOf(tx({ kind: 'income', incomeType: 'salary', amount: 230_000, gross: 300_000 }), ratios)).toEqual({ gross: 300_000, estimated: false });
    // 副業・その他は金額のまま
    expect(grossOf(tx({ kind: 'income', incomeType: 'side', amount: 50_000 }), ratios)).toEqual({ gross: 50_000, estimated: false });
  });
  it('shows which amount is take-home in the list', () => {
    expect(deductionSummary(tx({ kind: 'income', incomeType: 'salary', amount: 230_000 }), ratios)).toBe('手取り ・ 額面の目安 約¥291,000');
  });
  it('measures the real ratio from detailed records', () => {
    expect(measuredNetRatio([
      tx({ kind: 'income', incomeType: 'salary', amount: 233_000, gross: 300_000 }),
      tx({ kind: 'income', incomeType: 'salary', amount: 237_000, gross: 300_000 }),
      tx({ kind: 'income', incomeType: 'salary', amount: 200_000 }),
    ], 'salary')).toBe(0.783);
    expect(measuredNetRatio([], 'bonus')).toBeNull();
  });
  it('projects the yearly gross from take-home records (1〜9月 23万円・7月賞与32万円)', () => {
    const s: TaxSettings = { salaried: true, salaryAnnual: 4_000_000, socialInsuranceRate: 0.15, otherDeductions: 0, ...ratios };
    const txs = [
      ...Array.from({ length: 9 }, (_, i) => tx({ kind: 'income', incomeType: 'salary', amount: 230_000, date: `2026-0${i + 1}-25` })),
      tx({ kind: 'income', incomeType: 'bonus', amount: 320_000, date: '2026-07-10' }),
    ];
    // 額面の見込み：給与29.1万×9か月＋賞与40万 ＋ 10〜12月の給与29.1万×3
    expect(projectSalaryRevenue(txs, 2026, s, '2026-11-28')).toEqual({ amount: 291_000 * 12 + 400_000, recorded: 291_000 * 9 + 400_000, months: 9, fromRecords: true });
  });
});

import { payrollReport } from './payslip';

describe('給与・ボーナスの一覧', () => {
  it('lists salary and bonus separately with subtotals and the months covered', () => {
    const txs = [
      ...[1, 2, 3, 5, 6].map((m) => tx({ id: `s${m}`, kind: 'income', incomeType: 'salary', amount: 230_000, date: `2026-0${m}-25` })),
      tx({ id: 's4', kind: 'income', incomeType: 'salary', amount: 233_000, gross: 300_000, withholdingTax: 7_000, socialInsurance: 45_000, residentTax: 15_000, date: '2026-04-25' }),
      tx({ id: 'b7', kind: 'income', incomeType: 'bonus', amount: 320_000, date: '2026-07-10' }),
      tx({ id: 'old', kind: 'income', incomeType: 'salary', amount: 999, date: '2025-12-25' }),
    ];
    const r = payrollReport(txs, 2026, { netRatioSalary: 0.79, netRatioBonus: 0.8 });
    expect(r.salary.rows.map((x) => [x.date, x.net, x.gross, x.estimated])).toEqual([
      ['2026-01-25', 230_000, 291_000, true],
      ['2026-02-25', 230_000, 291_000, true],
      ['2026-03-25', 230_000, 291_000, true],
      ['2026-04-25', 233_000, 300_000, false],
      ['2026-05-25', 230_000, 291_000, true],
      ['2026-06-25', 230_000, 291_000, true],
    ]);
    expect(r.salary).toMatchObject({ net: 1_383_000, gross: 1_755_000, estimated: 5 });
    expect(r.bonus).toMatchObject({ net: 320_000, gross: 400_000, estimated: 1 });
    expect(r.gross).toBe(2_155_000);
    expect(r.salaryMonths).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r.missingMonths).toEqual([]);
    expect(payrollReport(txs.filter((t) => t.id !== 's3'), 2026).missingMonths).toEqual([3]);
  });
});
