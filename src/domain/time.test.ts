import { describe, expect, it } from 'vitest';
import { deriveDateOptions } from './dates';
import {
  addDays,
  dateInTimeZone,
  dateStartSeconds,
  formatDateDots,
  formatDatePill,
  formatTimeHHMM,
  getDayRangeMs,
  getWorkingTimeWindow,
  isValidDateString,
  isTimeOnStep,
  isValidTimeHHMM,
  listTimesInRange,
  parseTimeToMinutes,
  zonedDateTimeToUtcMs,
} from './time';
import type { WorkInterval } from './types';

const TZ = 'Europe/Moscow';

describe('parseTimeToMinutes / isValidTimeHHMM', () => {
  it('parses valid HH:MM values', () => {
    expect(parseTimeToMinutes('00:00')).toBe(0);
    expect(parseTimeToMinutes('11:30')).toBe(690);
    expect(parseTimeToMinutes('23:59')).toBe(1439);
    expect(isValidTimeHHMM('11:30')).toBe(true);
  });

  it('rejects malformed or out-of-range values', () => {
    expect(parseTimeToMinutes('')).toBeNull();
    expect(parseTimeToMinutes('9:30')).toBeNull();
    expect(parseTimeToMinutes('24:00')).toBeNull();
    expect(parseTimeToMinutes('12:60')).toBeNull();
    expect(parseTimeToMinutes('11:30:00')).toBeNull();
    expect(isValidTimeHHMM('abc')).toBe(false);
  });

  it('accepts only times aligned to the step (30 minutes)', () => {
    expect(isTimeOnStep('17:00', 30)).toBe(true);
    expect(isTimeOnStep('17:30', 30)).toBe(true);
    expect(isTimeOnStep('18:00', 30)).toBe(true);
    expect(isTimeOnStep('17:31', 30)).toBe(false);
    expect(isTimeOnStep('17:15', 30)).toBe(false);
    expect(isTimeOnStep('', 30)).toBe(false);
    expect(isTimeOnStep('17:00', 0)).toBe(false);
    expect(isTimeOnStep('17:00', -30)).toBe(false);
  });

  it('lists times in an inclusive range with a 30 minute step', () => {
    const times = listTimesInRange('09:00', '20:30', 30);
    expect(times).toHaveLength(24);
    expect(times[0]).toBe('09:00');
    expect(times[1]).toBe('09:30');
    expect(times).toContain('17:00');
    expect(times).toContain('17:30');
    expect(times).not.toContain('17:31');
    expect(times).not.toContain('08:30');
    expect(times).not.toContain('21:00');
    expect(times[times.length - 1]).toBe('20:30');
    expect(listTimesInRange('00:00', '23:30', 30)).toHaveLength(48);
    expect(listTimesInRange('09:00', '20:30', 7)).toEqual([]);
    expect(listTimesInRange('09:00', '20:30', 0)).toEqual([]);
    expect(listTimesInRange('20:30', '09:00', 30)).toEqual([]);
    expect(listTimesInRange('09:10', '10:00', 30)).toEqual([]);
  });
});

describe('time helpers (Europe/Moscow)', () => {
  it('converts Moscow wall-clock time to UTC', () => {
    expect(zonedDateTimeToUtcMs('2026-12-18', 0, 0, TZ)).toBe(Date.UTC(2026, 11, 17, 21, 0, 0));
    expect(zonedDateTimeToUtcMs('2026-12-18', 9, 0, TZ)).toBe(Date.UTC(2026, 11, 18, 6, 0, 0));
    expect(zonedDateTimeToUtcMs('2026-12-18', 23, 0, TZ)).toBe(Date.UTC(2026, 11, 18, 20, 0, 0));
  });

  it('returns day range [00:00, 24:00) in Moscow time', () => {
    const range = getDayRangeMs('2026-12-18', TZ);
    expect(range.startMs).toBe(Date.UTC(2026, 11, 17, 21, 0, 0));
    expect(range.endMs).toBe(Date.UTC(2026, 11, 18, 21, 0, 0));
    expect(range.endMs - range.startMs).toBe(24 * 60 * 60 * 1000);
    expect(dateStartSeconds('2026-12-18', TZ)).toBe(Date.UTC(2026, 11, 17, 21, 0, 0) / 1000);
  });

  it('formats time and date in Moscow time regardless of input UTC day', () => {
    expect(formatTimeHHMM(Date.UTC(2026, 11, 18, 8, 30), TZ)).toBe('11:30');
    expect(formatTimeHHMM(Date.UTC(2026, 11, 17, 21, 5), TZ)).toBe('00:05');
    expect(dateInTimeZone(Date.UTC(2026, 11, 17, 21, 0), TZ)).toBe('2026-12-18');
    expect(dateInTimeZone(Date.UTC(2026, 11, 18, 20, 59), TZ)).toBe('2026-12-18');
    expect(dateInTimeZone(Date.UTC(2026, 11, 18, 21, 0), TZ)).toBe('2026-12-19');
  });

  it('formats date labels', () => {
    expect(formatDateDots('2026-12-18')).toBe('18.12.2026');
    expect(formatDatePill('2026-12-18')).toBe('Пт, 18.12');
    expect(formatDatePill('2026-12-19')).toBe('Сб, 19.12');
    expect(formatDatePill('2027-01-01')).toBe('Пт, 01.01');
  });

  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('validates ISO dates', () => {
    expect(isValidDateString('2026-12-18')).toBe(true);
    expect(isValidDateString('2026-02-30')).toBe(false);
    expect(isValidDateString('2026-13-01')).toBe(false);
    expect(isValidDateString('18.12.2026')).toBe(false);
  });

  it('builds getWorkingTime window: last day of previous month .. 2nd day of next month', () => {
    const window = getWorkingTimeWindow('2026-12-18', TZ);
    expect(window.month).toBe('2026-12');
    expect(window.fromDate).toBe('2026-11-30');
    expect(window.toDate).toBe('2027-01-02');
    expect(window.fromTs).toBe(Date.UTC(2026, 10, 29, 21, 0, 0) / 1000);
    // 2027-01-02 23:59:59 МСК = 20:59:59 UTC
    expect(window.toTs).toBe(Date.UTC(2027, 0, 2, 20, 59, 59) / 1000);
  });
});

describe('deriveDateOptions', () => {
  const interval = (date: string): WorkInterval => ({
    fromTs: zonedDateTimeToUtcMs(date, 9, 0, TZ) / 1000,
    toTs: zonedDateTimeToUtcMs(date, 23, 0, TZ) / 1000,
  });

  it('keeps working days not earlier than today plus default date, sorted ascending', () => {
    const intervals = [
      [interval('2026-12-17')],
      [interval('2026-12-18')],
      [interval('2026-12-20')],
    ];
    const dates = deriveDateOptions(intervals, TZ, '2026-12-18', '2026-12-19');
    expect(dates).toEqual(['2026-12-18', '2026-12-19', '2026-12-20']);
  });

  it('always includes the default date even when there are no working intervals or it is in the past', () => {
    expect(deriveDateOptions([], TZ, '2026-12-18', '2026-12-25')).toEqual(['2026-12-25']);
    expect(deriveDateOptions([[interval('2026-12-18')]], TZ, '2026-12-18', '2026-12-17')).toEqual([
      '2026-12-17',
      '2026-12-18',
    ]);
  });

  it('deduplicates dates across resources', () => {
    const dates = deriveDateOptions(
      [[interval('2026-12-18')], [interval('2026-12-18')], [interval('2026-12-19')]],
      TZ,
      '2026-12-18',
      '2026-12-18',
    );
    expect(dates).toEqual(['2026-12-18', '2026-12-19']);
  });
});
