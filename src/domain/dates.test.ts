import { describe, expect, it } from 'vitest';
import { addDays, addMonths, daysBetween, inRange, isIsoDate, monthOf, monthRange, overlap } from './dates';

describe('dates', () => {
  it('validates real calendar dates only', () => {
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate('2026-3-1')).toBe(false);
    expect(isIsoDate('03/01/2026')).toBe(false);
  });

  it('counts days across month, year and DST boundaries', () => {
    expect(daysBetween('2026-01-31', '2026-02-01')).toBe(1);
    expect(daysBetween('2025-12-31', '2026-01-01')).toBe(1);
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2);
    expect(daysBetween('2026-03-09', '2026-03-07')).toBe(-2);
    expect(addDays('2026-02-27', 3)).toBe('2026-03-02');
  });

  it('rejects invalid dates instead of guessing', () => {
    expect(() => daysBetween('2026-02-30', '2026-03-01')).toThrow(RangeError);
    expect(inRange('2026-02-30', { start: '2026-01-01', end: '2026-12-31' })).toBe(false);
  });

  it('computes inclusive overlaps', () => {
    expect(overlap({ start: '2026-01-15', end: '2026-02-14' }, { start: '2026-02-01', end: '2026-02-28' })).toEqual({
      start: '2026-02-01',
      end: '2026-02-14',
    });
    expect(overlap({ start: '2026-01-01', end: '2026-01-31' }, { start: '2026-01-31', end: '2026-02-28' })).toEqual({
      start: '2026-01-31',
      end: '2026-01-31',
    });
    expect(overlap({ start: '2026-01-01', end: '2026-01-30' }, { start: '2026-01-31', end: '2026-02-28' })).toBeNull();
  });
});

describe('months', () => {
  it('gives the days of a month', () => {
    expect(monthRange('2026-02')).toEqual({ start: '2026-02-01', end: '2026-02-28' });
    expect(monthRange('2028-02')).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    expect(monthRange('2026-12')).toEqual({ start: '2026-12-01', end: '2026-12-31' });
    expect(() => monthRange('2026-13')).toThrow(RangeError);
  });

  it('steps across years', () => {
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-03', -12)).toBe('2025-03');
    expect(monthOf('2026-03-15')).toBe('2026-03');
  });
});
