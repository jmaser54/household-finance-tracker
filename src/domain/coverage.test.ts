import { describe, expect, it } from 'vitest';
import { comparable, monthCoverage } from './coverage';

const s = (accountId: string, periodStart: string, periodEnd: string) => ({ accountId, periodStart, periodEnd });

describe('monthCoverage', () => {
  it('is complete when one statement covers every day of the month', () => {
    const c = monthCoverage([s('chk', '2026-03-01', '2026-03-31')], '2026-03');
    expect(c).toMatchObject({ complete: true, accountIds: ['chk'], gaps: [] });
  });

  it('is complete when statements together cover the month, whatever their cycle', () => {
    const card = [s('card', '2026-02-18', '2026-03-17'), s('card', '2026-03-18', '2026-04-17')];
    expect(monthCoverage(card, '2026-03').complete).toBe(true);
  });

  it('covers days with no transactions: coverage comes only from statement dates', () => {
    // No transactions are involved at all; a statement period is enough.
    expect(monthCoverage([s('sav', '2026-02-01', '2026-02-28')], '2026-02').complete).toBe(true);
  });

  it("doesn't let an account make months outside its own statement history incomplete", () => {
    const statements = [
      s('chk', '2026-01-01', '2026-01-31'),
      s('chk', '2026-02-01', '2026-02-28'),
      s('chk', '2026-03-01', '2026-03-31'),
      s('card', '2026-03-01', '2026-03-31'), // card statements start in March
    ];
    expect(monthCoverage(statements, '2026-01')).toMatchObject({ complete: true, accountIds: ['chk'] });
    expect(monthCoverage(statements, '2026-03')).toMatchObject({ complete: true, accountIds: ['card', 'chk'] });
  });

  it('treats the partial first and last months of an account’s history as incomplete', () => {
    const card = [s('card', '2026-02-18', '2026-03-17'), s('card', '2026-03-18', '2026-04-17')];
    expect(monthCoverage(card, '2026-02')).toMatchObject({
      complete: false,
      gaps: [{ accountId: 'card', missing: [{ start: '2026-02-01', end: '2026-02-17' }] }],
    });
    expect(monthCoverage(card, '2026-04')).toMatchObject({
      complete: false,
      gaps: [{ accountId: 'card', missing: [{ start: '2026-04-18', end: '2026-04-30' }] }],
    });
  });

  it('is incomplete when there is a gap between statements, naming the missing days', () => {
    const statements = [s('chk', '2026-03-01', '2026-03-10'), s('chk', '2026-03-13', '2026-03-31')];
    expect(monthCoverage(statements, '2026-03')).toMatchObject({
      complete: false,
      gaps: [{ accountId: 'chk', missing: [{ start: '2026-03-11', end: '2026-03-12' }] }],
    });
  });

  it('is incomplete when any one account in the month has a gap', () => {
    const statements = [s('chk', '2026-03-01', '2026-03-31'), s('card', '2026-02-20', '2026-03-19'), s('card', '2026-03-21', '2026-04-19')];
    const c = monthCoverage(statements, '2026-03');
    expect(c.complete).toBe(false);
    expect(c.gaps).toEqual([{ accountId: 'card', missing: [{ start: '2026-03-20', end: '2026-03-20' }] }]);
  });

  it('handles overlapping and duplicate periods', () => {
    const statements = [s('chk', '2026-03-01', '2026-03-20'), s('chk', '2026-03-05', '2026-03-15'), s('chk', '2026-03-01', '2026-03-20'), s('chk', '2026-03-21', '2026-04-02')];
    expect(monthCoverage(statements, '2026-03').complete).toBe(true);
  });

  it('is not complete when no account reaches into the month', () => {
    expect(monthCoverage([s('chk', '2026-03-01', '2026-03-31')], '2026-05')).toMatchObject({ complete: false, accountIds: [] });
    expect(monthCoverage([], '2026-03').complete).toBe(false);
  });

  it('handles February in leap years', () => {
    expect(monthCoverage([s('chk', '2028-02-01', '2028-02-28')], '2028-02').complete).toBe(false);
    expect(monthCoverage([s('chk', '2028-02-01', '2028-02-29')], '2028-02').complete).toBe(true);
  });

  it('ignores malformed periods', () => {
    expect(monthCoverage([s('chk', '2026-03-31', '2026-03-01')], '2026-03').accountIds).toEqual([]);
  });
});

describe('comparable', () => {
  const statements = [
    s('chk', '2026-01-01', '2026-01-31'),
    s('chk', '2026-02-01', '2026-02-28'),
    s('chk', '2026-03-01', '2026-03-31'),
    s('card', '2026-03-01', '2026-03-31'),
    s('chk', '2026-04-01', '2026-04-30'),
    s('card', '2026-04-01', '2026-04-29'),
  ];
  const month = (m: string) => monthCoverage(statements, m);

  it('compares two complete months with the same accounts', () => {
    expect(comparable(month('2026-01'), month('2026-02'))).toBe(true);
  });

  it("doesn't compare complete months whose accounts differ", () => {
    expect(month('2026-02').complete && month('2026-03').complete).toBe(true);
    expect(comparable(month('2026-02'), month('2026-03'))).toBe(false);
  });

  it("doesn't compare when either month is incomplete", () => {
    expect(comparable(month('2026-03'), month('2026-04'))).toBe(false);
  });
});
