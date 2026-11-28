import { useEffect, useMemo, useRef, useState } from 'react';
import type { ExpenseGroup, IncomeType, Kind, Source, Transaction } from '../types';
import { EXPENSE_CATEGORIES, GROUP_LABEL, INCOME_LABEL, KIND_LABEL, defaultGroupFor, guessCategory } from '../lib/categories';
import { today } from '../lib/date';
import { parseVoiceText, type ParsedEntry } from '../lib/voiceParser';
import { parseSharedText } from '../lib/shareParser';
import { grossOf, isPayroll, sideWithholding, takeHome } from '../lib/payslip';
import { useStore, type NewTransaction } from '../store';
import { VoiceButton } from './VoiceButton';
import { ReceiptScanner } from './ReceiptScanner';

interface Props {
  editing?: Transaction | null;
  initialKind?: Kind;
  initialMode?: 'manual' | 'voice' | 'receipt';
  /** 共有メニューから送られた写真（レシートとして読み取る） */
  sharedImage?: File;
  /** 共有メニューから送られたテキスト */
  sharedText?: string;
  onClose(): void;
}

interface FormState {
  kind: Kind;
  date: string;
  amount: string;
  memo: string;
  group: ExpenseGroup;
  category: string;
  sideExpense: boolean;
  /** 買った商品（1行に1つ） */
  items: string;
  /** ご利用内容（買物など） */
  detail: string;
  incomeType: IncomeType;
  /** 額面と控除（収入のみ・任意） */
  gross: string;
  withholdingTax: string;
  socialInsurance: string;
  residentTax: string;
  otherDeduction: string;
  person: string;
  payout: string;
  hitCost: string;
  source: Source;
}

function fromTx(t: Transaction): FormState {
  return {
    kind: t.kind,
    date: t.date,
    amount: String(t.amount || ''),
    memo: t.memo,
    group: t.group ?? 'personal',
    category: t.category ?? 'その他',
    sideExpense: !!t.sideExpense,
    items: (t.items ?? []).join('\n'),
    detail: t.detail ?? '',
    incomeType: t.incomeType ?? 'side',
    gross: t.gross != null ? String(t.gross) : '',
    withholdingTax: t.withholdingTax ? String(t.withholdingTax) : '',
    socialInsurance: t.socialInsurance ? String(t.socialInsurance) : '',
    residentTax: t.residentTax ? String(t.residentTax) : '',
    otherDeduction: t.otherDeduction ? String(t.otherDeduction) : '',
    person: t.person ?? '',
    payout: t.payout ? String(t.payout) : '',
    hitCost: t.hitCost ? String(t.hitCost) : '',
    source: t.source,
  };
}

const blank = (kind: Kind): FormState => ({
  kind, date: today(), amount: '', memo: '', group: 'personal', category: '食費', sideExpense: false, items: '', detail: '',
  incomeType: 'side', gross: '', withholdingTax: '', socialInsurance: '', residentTax: '', otherDeduction: '',
  person: '', payout: '', hitCost: '', source: 'manual',
});

const KINDS: Kind[] = ['expense', 'income', 'lend', 'repay', 'keiba'];

const num = (s: string) => Math.max(0, Math.round(Number(s.replace(/[,，]/g, '')) || 0));

export function EntryForm({ editing, initialKind = 'expense', initialMode = 'manual', sharedImage, sharedText, onClose }: Props) {
  const { data, addTransactions, updateTransaction, deleteTransaction } = useStore();
  const [f, setF] = useState<FormState>(() => (editing ? fromTx(editing) : blank(initialKind)));
  const [mode, setMode] = useState(editing ? 'manual' : sharedImage ? 'receipt' : initialMode);
  const [heard, setHeard] = useState('');
  const [heardFrom, setHeardFrom] = useState<'voice' | 'share'>('voice');
  const [error, setError] = useState('');
  const [categoryTouched, setCategoryTouched] = useState(!!editing);
  const amountRef = useRef<HTMLInputElement>(null);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((p) => ({ ...p, [k]: v }));

  const people = useMemo(
    () => [...new Set(data.transactions.filter((t) => t.person).map((t) => t.person!))].sort(),
    [data.transactions],
  );

  useEffect(() => {
    if (mode === 'manual') amountRef.current?.focus();
  }, [mode]);

  // メモからカテゴリを推定（ユーザーが手で選んだら上書きしない）
  const onMemo = (memo: string) => {
    setF((p) => {
      const next = { ...p, memo };
      if (!categoryTouched && p.kind === 'expense' && memo.trim()) {
        const c = guessCategory(memo);
        if (c !== 'その他') {
          next.category = c;
          next.group = defaultGroupFor(c);
        }
      }
      return next;
    });
  };

  const applyParsed = (text: string, p: ParsedEntry, from: 'voice' | 'share') => {
    setHeard(text);
    setHeardFrom(from);
    setF((prev) => ({
      ...prev,
      kind: p.kind,
      date: p.date,
      amount: p.amount ? String(p.amount) : prev.amount,
      memo: p.memo || prev.memo,
      group: p.group ?? prev.group,
      category: p.category ?? prev.category,
      incomeType: p.incomeType ?? prev.incomeType,
      person: p.person ?? prev.person,
      payout: p.payout ? String(p.payout) : prev.payout,
      source: from === 'voice' ? 'voice' : 'manual',
    }));
    setCategoryTouched(true);
    setMode('manual');
  };

  const onVoice = (text: string) => applyParsed(text, parseVoiceText(text), 'voice');

  // 共有メニューから送られたテキストを読み取る
  useEffect(() => {
    if (sharedText && !editing) applyParsed(sharedText, parseSharedText(sharedText), 'share');
    // 最初に開いたときだけ
  }, []);

  const onReceipt = (r: { date: string | null; amount: number | null; store: string; category: string }) => {
    setF((prev) => ({
      ...prev,
      kind: 'expense',
      date: r.date ?? prev.date,
      amount: r.amount ? String(r.amount) : prev.amount,
      memo: r.store || prev.memo,
      category: r.category,
      group: defaultGroupFor(r.category),
      source: 'receipt',
    }));
    setCategoryTouched(true);
    setMode('manual');
  };

  // 収入で額面を入れた場合は、手取り＝額面−控除を金額にする
  const payroll = isPayroll(f.incomeType);
  const deductions = {
    withholdingTax: num(f.withholdingTax),
    socialInsurance: payroll ? num(f.socialInsurance) : 0,
    residentTax: payroll ? num(f.residentTax) : 0,
    otherDeduction: payroll ? num(f.otherDeduction) : 0,
  };
  const hasGross = f.kind === 'income' && f.incomeType !== 'other' && num(f.gross) > 0;
  const net = hasGross ? takeHome(num(f.gross), deductions) : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (net != null && net <= 0) return setError('控除の合計が額面を超えています');
    const amount = net ?? num(f.amount);
    if (f.kind !== 'keiba' && amount <= 0) return setError('金額を入力してください');
    if (f.kind === 'keiba' && amount <= 0 && num(f.payout) <= 0) return setError('購入額か払戻額を入力してください');
    if ((f.kind === 'lend' || f.kind === 'repay') && !f.person.trim()) return setError('相手の名前を入力してください');

    const tx: NewTransaction = { kind: f.kind, date: f.date, amount, memo: f.memo.trim(), source: f.source };
    if (f.kind === 'expense') {
      const items = f.items.split('\n').map((x) => x.trim()).filter(Boolean);
      Object.assign(tx, { group: f.group, category: f.category, sideExpense: f.sideExpense || undefined, items: items.length ? items : undefined, detail: f.detail.trim() || undefined });
    }
    if (f.kind === 'income') {
      tx.incomeType = f.incomeType;
      if (hasGross) {
        Object.assign(tx, {
          gross: num(f.gross),
          withholdingTax: deductions.withholdingTax || undefined,
          socialInsurance: deductions.socialInsurance || undefined,
          residentTax: deductions.residentTax || undefined,
          otherDeduction: deductions.otherDeduction || undefined,
        });
      }
    }
    if (f.kind === 'lend' || f.kind === 'repay') tx.person = f.person.trim();
    if (f.kind === 'keiba') {
      tx.payout = num(f.payout);
      tx.hitCost = num(f.hitCost) || undefined;
    }

    if (editing) {
      // 種類が変わった場合に古い項目が残らないようにする
      updateTransaction(editing.id, {
        group: undefined, category: undefined, sideExpense: undefined, items: undefined, detail: undefined, incomeType: undefined,
        gross: undefined, withholdingTax: undefined, socialInsurance: undefined, residentTax: undefined, otherDeduction: undefined,
        person: undefined, payout: undefined, hitCost: undefined, ...tx,
      });
    } else {
      addTransactions([tx]);
    }
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="明細の入力" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>{editing ? '明細を編集' : '明細を追加'}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="閉じる">✕</button>
        </header>

        {!editing && (
          <div className="seg" role="tablist">
            <button type="button" className={mode === 'manual' ? 'on' : ''} onClick={() => setMode('manual')}>✏️ 手入力</button>
            <button type="button" className={mode === 'voice' ? 'on' : ''} onClick={() => setMode('voice')}>🎤 音声</button>
            <button type="button" className={mode === 'receipt' ? 'on' : ''} onClick={() => setMode('receipt')}>📷 レシート</button>
          </div>
        )}

        {mode === 'voice' && <VoiceButton onResult={onVoice} />}
        {mode === 'receipt' && <ReceiptScanner onResult={onReceipt} initialFile={sharedImage} />}

        {mode === 'manual' && (
          <form onSubmit={submit} className="form">
            {heard && (
              <p className="hint">
                {heardFrom === 'voice' ? '🎤' : '📤 共有された'}「{heard.length > 60 ? `${heard.slice(0, 60)}…` : heard}」から入力しました。内容を確認してください。
              </p>
            )}
            {f.source === 'receipt' && !editing && <p className="hint">📷 レシートから読み取りました。内容を確認してください。</p>}

            <div className="chips">
              {KINDS.map((k) => (
                <button type="button" key={k} className={`chip kind-${k} ${f.kind === k ? 'on' : ''}`} onClick={() => set('kind', k)}>
                  {KIND_LABEL[k]}
                </button>
              ))}
            </div>

            <label>
              日付
              <input type="date" value={f.date} onChange={(e) => set('date', e.target.value)} required />
            </label>

            {(f.kind === 'lend' || f.kind === 'repay') && (
              <label>
                {f.kind === 'lend' ? '誰に貸した？' : '誰から返ってきた？'}
                <input list="people" value={f.person} onChange={(e) => set('person', e.target.value)} placeholder="名前" />
                <datalist id="people">{people.map((p) => <option key={p} value={p} />)}</datalist>
              </label>
            )}

            <label>
              {f.kind === 'keiba' ? '購入額' : f.kind === 'lend' ? '貸した金額' : f.kind === 'repay' ? '返ってきた金額' : f.kind === 'income' ? '金額（手取り・入金額）' : '金額'}
              <div className="yen-input">
                <span>¥</span>
                <input
                  ref={amountRef}
                  inputMode="numeric"
                  value={net != null ? String(net) : f.amount}
                  readOnly={net != null}
                  onChange={(e) => set('amount', e.target.value)}
                  placeholder="0"
                />
              </div>
            </label>

            {f.kind === 'keiba' && (
              <>
                <label>
                  払戻額
                  <div className="yen-input"><span>¥</span><input inputMode="numeric" value={f.payout} onChange={(e) => set('payout', e.target.value)} placeholder="0" /></div>
                </label>
                <label>
                  的中した馬券の購入額 <small>（任意・税金計算用）</small>
                  <div className="yen-input"><span>¥</span><input inputMode="numeric" value={f.hitCost} onChange={(e) => set('hitCost', e.target.value)} placeholder="0" /></div>
                </label>
                {(num(f.amount) > 0 || num(f.payout) > 0) && (
                  <p className={`keiba-net ${num(f.payout) - num(f.amount) >= 0 ? 'plus' : 'minus'}`}>
                    収支 {num(f.payout) - num(f.amount) >= 0 ? '+' : ''}{(num(f.payout) - num(f.amount)).toLocaleString()}円
                  </p>
                )}
              </>
            )}

            {f.kind === 'expense' && (
              <>
                <div className="field">
                  <span className="field-label">分類</span>
                  <div className="seg small">
                    {(Object.keys(GROUP_LABEL) as ExpenseGroup[]).map((g) => (
                      <button type="button" key={g} className={f.group === g ? 'on' : ''} onClick={() => set('group', g)}>{GROUP_LABEL[g]}</button>
                    ))}
                  </div>
                </div>
                <label>
                  カテゴリ
                  <select
                    value={f.category}
                    onChange={(e) => {
                      setCategoryTouched(true);
                      setF((p) => ({ ...p, category: e.target.value, group: defaultGroupFor(e.target.value) }));
                    }}
                  >
                    {EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                  </select>
                </label>
                <label className="check">
                  <input type="checkbox" checked={f.sideExpense} onChange={(e) => set('sideExpense', e.target.checked)} />
                  副業の経費として計上する
                </label>
              </>
            )}

            {f.kind === 'income' && (
              <div className="field">
                <span className="field-label">収入の種類</span>
                <div className="seg small">
                  {(Object.keys(INCOME_LABEL) as IncomeType[]).map((t) => (
                    <button type="button" key={t} className={f.incomeType === t ? 'on' : ''} onClick={() => set('incomeType', t)}>{INCOME_LABEL[t]}</button>
                  ))}
                </div>
                {f.incomeType === 'side' && <small className="muted">副業の収入は税金の概算に使われます</small>}
                {payroll && !hasGross && num(f.amount) > 0 && (
                  <small className="muted">
                    金額は差引支給額（手取り）として記録します。額面の目安：約
                    {grossOf({ kind: 'income', incomeType: f.incomeType, amount: num(f.amount) } as Transaction, data.settings.tax).gross.toLocaleString()}
                    円（税金・年末調整の計算に使います）
                  </small>
                )}
              </div>
            )}

            {f.kind === 'income' && f.incomeType !== 'other' && (
              <details className="breakdown" open={!!f.gross}>
                <summary>{payroll ? '給与明細の内訳（源泉徴収・控除）を入れる' : '源泉徴収を入れる'} <small className="muted">任意</small></summary>
                <div className="form">
                  <label>
                    {payroll ? '額面（総支給額）' : '報酬額（額面）'}
                    <div className="yen-input"><span>¥</span><input inputMode="numeric" value={f.gross} onChange={(e) => set('gross', e.target.value)} placeholder="0" /></div>
                  </label>
                  <label>
                    所得税（源泉徴収）
                    <div className="yen-input"><span>¥</span><input inputMode="numeric" value={f.withholdingTax} onChange={(e) => set('withholdingTax', e.target.value)} placeholder="0" /></div>
                  </label>
                  {!payroll && (
                    <button type="button" className="btn small" disabled={!num(f.gross)} onClick={() => set('withholdingTax', String(sideWithholding(num(f.gross))))}>
                      10.21% で計算（報酬から源泉徴収される場合）
                    </button>
                  )}
                  {payroll && (
                    <>
                      <label>
                        社会保険料（健康保険・厚生年金・雇用保険）
                        <div className="yen-input"><span>¥</span><input inputMode="numeric" value={f.socialInsurance} onChange={(e) => set('socialInsurance', e.target.value)} placeholder="0" /></div>
                      </label>
                      <label>
                        住民税
                        <div className="yen-input"><span>¥</span><input inputMode="numeric" value={f.residentTax} onChange={(e) => set('residentTax', e.target.value)} placeholder="0" /></div>
                      </label>
                      <label>
                        その他の控除（財形・組合費など）
                        <div className="yen-input"><span>¥</span><input inputMode="numeric" value={f.otherDeduction} onChange={(e) => set('otherDeduction', e.target.value)} placeholder="0" /></div>
                      </label>
                    </>
                  )}
                  {net != null && (
                    <p className={`keiba-net ${net > 0 ? 'plus' : 'minus'}`}>手取り {net.toLocaleString()}円（金額に入ります）</p>
                  )}
                </div>
              </details>
            )}

            <label>
              {f.kind === 'keiba' ? 'レース・メモ' : 'メモ・店名'}
              <input value={f.memo} onChange={(e) => onMemo(e.target.value)} placeholder={f.kind === 'keiba' ? '例: 東京11R 天皇賞' : '例: スーパー'} />
            </label>

            {f.kind === 'expense' && (f.detail || f.source === 'gmail') && (
              <label>
                ご利用内容
                <input value={f.detail} onChange={(e) => set('detail', e.target.value)} placeholder="例: 買物" />
              </label>
            )}

            {f.kind === 'expense' && (
              <label>
                買った商品 <small>（任意・1行に1つ）</small>
                <textarea rows={Math.min(6, Math.max(2, f.items.split('\n').length))} value={f.items} onChange={(e) => set('items', e.target.value)} placeholder={'例: ティッシュ 5箱\nしょうゆ'} />
              </label>
            )}

            {error && <p className="error">{error}</p>}

            <div className="form-actions">
              {editing && (
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    if (confirm('この明細を削除しますか？')) {
                      deleteTransaction(editing.id);
                      onClose();
                    }
                  }}
                >
                  削除
                </button>
              )}
              <span className="grow" />
              <button type="button" className="btn" onClick={onClose}>キャンセル</button>
              <button type="submit" className="btn primary">保存</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
