import type { IncomeType, Kind } from '../types';
import type { NewTransaction } from '../store';

/**
 * 開くだけで明細を追加できるリンク（#add=…）。
 * 追加前に一覧を見せて確認する。明細ごとに決まったIDを持たせ、同じリンクを何度開いても二重に追加されない。
 */

interface LinkEntry {
  /** 明細のID（重複防止） */
  id: string;
  d: string;
  k: Kind;
  a: number;
  m?: string;
  t?: IncomeType;
  /** 支出の分類・カテゴリ */
  g?: 'personal' | 'living';
  c?: string;
}

const toB64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

export function addLink(base: string, txs: (NewTransaction & { id: string })[]): string {
  const entries: LinkEntry[] = txs.map((t) => ({
    id: t.id, d: t.date, k: t.kind, a: t.amount, m: t.memo || undefined, t: t.incomeType, g: t.group, c: t.category,
  }));
  return `${base}#add=${toB64(JSON.stringify(entries))}`;
}

const KINDS: Kind[] = ['expense', 'income', 'lend', 'repay', 'keiba'];
const INCOME_TYPES: IncomeType[] = ['salary', 'bonus', 'side', 'other'];

/** リンクから明細を取り出す。形が正しくないものは無視する */
export function entriesFromLink(text: string): NewTransaction[] {
  const m = text.match(/add=([\w-]+)/);
  if (!m) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(fromB64(m[1]));
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return (raw as LinkEntry[])
    .filter((e) => typeof e.id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.d) && KINDS.includes(e.k) && Number.isFinite(e.a) && e.a > 0)
    .slice(0, 500)
    .map((e) => ({
      id: `link-${e.id.replace(/[^\w-]/g, '_')}`,
      date: e.d,
      kind: e.k,
      amount: Math.round(e.a),
      memo: String(e.m ?? '').slice(0, 100),
      source: 'manual' as const,
      ...(e.k === 'income' ? { incomeType: INCOME_TYPES.includes(e.t as IncomeType) ? e.t : 'other' } : {}),
      ...(e.k === 'expense' ? { group: e.g === 'living' ? 'living' : 'personal', category: String(e.c ?? 'その他').slice(0, 20) } : {}),
    }));
}
