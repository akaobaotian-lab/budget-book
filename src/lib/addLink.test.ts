import { describe, expect, it } from 'vitest';
import { addLink, entriesFromLink } from './addLink';

describe('add link', () => {
  it('round-trips entries with fixed ids', () => {
    const link = addLink('https://example.github.io/budget-book/', [
      { id: 'salary-2026-01', date: '2026-01-25', kind: 'income', amount: 230000, memo: '1月分 給与', source: 'manual', incomeType: 'salary' },
      { id: 'bonus-2026-07', date: '2026-07-10', kind: 'income', amount: 320000, memo: '夏の賞与', source: 'manual', incomeType: 'bonus' },
    ]);
    expect(entriesFromLink(link)).toEqual([
      { id: 'link-salary-2026-01', date: '2026-01-25', kind: 'income', amount: 230000, memo: '1月分 給与', source: 'manual', incomeType: 'salary' },
      { id: 'link-bonus-2026-07', date: '2026-07-10', kind: 'income', amount: 320000, memo: '夏の賞与', source: 'manual', incomeType: 'bonus' },
    ]);
  });
  it('ignores broken or invalid entries', () => {
    expect(entriesFromLink('https://x/#add=@@@')).toEqual([]);
    const bad = Buffer.from(JSON.stringify([{ id: 'a', d: '2026/01/25', k: 'income', a: 1 }, { id: 'b', d: '2026-01-25', k: 'hack', a: 1 }, { id: 'c', d: '2026-01-25', k: 'income', a: -5 }])).toString('base64url');
    expect(entriesFromLink(`#add=${bad}`)).toEqual([]);
  });
});
