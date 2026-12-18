import { describe, expect, it } from 'vitest';
import {
  computeSlotsForResource,
  filterSlotsByTimeWindow,
  roundUpStartAfterNow,
  type SlotComputationParams,
} from './slots';
import { addDays, zonedDateTimeToUtcMs } from './time';
import type { WorkInterval } from './types';

const TZ = 'Europe/Moscow';
const DATE = '2026-12-18';
/** 18.12.2026 08:00 МСК */
const BEFORE_DAY_MS = Date.UTC(2026, 11, 18, 5, 0, 0);

function moscowMs(hour: number, minute: number, date: string = DATE): number {
  return zonedDateTimeToUtcMs(date, hour, minute, TZ);
}

function work(fromHour: number, toHour: number, date: string = DATE): WorkInterval[] {
  return [
    {
      fromTs: moscowMs(fromHour, 0, date) / 1000,
      toTs: moscowMs(toHour, 0, date) / 1000,
    },
  ];
}

function occ(resourceIds: number[], fromHour: number, fromMinute: number, toHour: number, toMinute: number, date: string = DATE) {
  return {
    resourcesIds: resourceIds,
    fromTs: moscowMs(fromHour, fromMinute, date) / 1000,
    toTs: moscowMs(toHour, toMinute, date) / 1000,
  };
}

function compute(overrides: Partial<SlotComputationParams> = {}) {
  return computeSlotsForResource({
    resourceId: 38,
    slotSizeMin: 150,
    timezone: TZ,
    date: DATE,
    workingIntervals: work(9, 23),
    occupancy: [],
    nowMs: BEFORE_DAY_MS,
    ...overrides,
  });
}

describe('filterSlotsByTimeWindow', () => {
  const slots = compute();

  it('keeps slots within ±30 minutes of 11:30 inclusive (11:00, 11:30, 12:00)', () => {
    const filtered = filterSlotsByTimeWindow(slots, '11:30', 30);
    expect(filtered.map((slot) => slot.time)).toEqual(['11:00', '11:30', '12:00']);
  });

  it('supports arbitrary minute targets and boundary times', () => {
    expect(filterSlotsByTimeWindow(slots, '09:15', 30).map((slot) => slot.time)).toEqual([
      '09:00',
      '09:30',
    ]);
    expect(filterSlotsByTimeWindow(slots, '20:30', 30).map((slot) => slot.time)).toEqual([
      '20:00',
      '20:30',
    ]);
    expect(filterSlotsByTimeWindow(slots, '08:00', 30)).toEqual([]);
  });

  it('returns all slots when target time is invalid or window is negative', () => {
    expect(filterSlotsByTimeWindow(slots, '', 30)).toHaveLength(24);
    expect(filterSlotsByTimeWindow(slots, '25:00', 30)).toHaveLength(24);
    expect(filterSlotsByTimeWindow(slots, '11:30', -1)).toHaveLength(24);
  });
});

describe('computeSlotsForResource (spec §6.1)', () => {
  it('free day for shields 1–12: 09:00 .. 20:30 every 30 minutes, 24 slots', () => {
    const slots = compute();
    const times = slots.map((slot) => slot.time);
    expect(times).toHaveLength(24);
    expect(times[0]).toBe('09:00');
    expect(times[1]).toBe('09:30');
    expect(times[times.length - 1]).toBe('20:30');
    expect(times).not.toContain('21:00');
    expect(times).not.toContain('08:30');
    expect(times).toEqual([...times].sort());
  });

  it('shield 13 shortened day: 17:00 .. 20:30, 8 slots', () => {
    const slots = compute({ resourceId: 164, workingIntervals: work(17, 23) });
    expect(slots.map((slot) => slot.time)).toEqual([
      '17:00',
      '17:30',
      '18:00',
      '18:30',
      '19:00',
      '19:30',
      '20:00',
      '20:30',
    ]);
  });

  it('returns no slots when working intervals are empty or date has no work', () => {
    expect(compute({ workingIntervals: [] })).toEqual([]);
    expect(compute({ workingIntervals: work(9, 23, addDays(DATE, 1)) })).toEqual([]);
  });

  it('does not show slots in the past for past dates', () => {
    expect(compute({ nowMs: moscowMs(8, 0, addDays(DATE, 1)) })).toEqual([]);
  });

  it('ignores the current time for future dates', () => {
    const slots = compute({ nowMs: moscowMs(8, 0, addDays(DATE, -1)) });
    expect(slots).toHaveLength(24);
    expect(slots[0]?.time).toBe('09:00');
  });

  it('rounds the nearest start up to the 30-minute grid after now', () => {
    const cases: Array<[number, number, string]> = [
      [10, 12, '10:30'],
      [10, 25, '10:30'],
      [10, 27, '11:00'], // ровно 3 минуты до старта -> следующий шаг
      [10, 30, '11:00'], // старт не может быть <= now
      [10, 56, '11:00'],
      [10, 58, '11:30'],
      [20, 0, '20:30'],
    ];
    for (const [hour, minute, expected] of cases) {
      const slots = compute({ nowMs: moscowMs(hour, minute) });
      expect(slots[0]?.time, `${hour}:${minute}`).toBe(expected);
    }
    expect(compute({ nowMs: moscowMs(20, 30) })).toEqual([]);
    expect(compute({ nowMs: moscowMs(23, 0) })).toEqual([]);
  });

  it('roundUpStartAfterNow handles boundaries', () => {
    const dayStart = moscowMs(0, 0);
    const step = 30 * 60 * 1000;
    expect(roundUpStartAfterNow(dayStart + 10 * 3600_000 + 12 * 60_000, dayStart, step)).toBe(
      dayStart + 10.5 * 3600_000,
    );
    expect(roundUpStartAfterNow(dayStart + 10 * 3600_000 + 27 * 60_000, dayStart, step)).toBe(
      dayStart + 11 * 3600_000,
    );
    expect(roundUpStartAfterNow(dayStart + 23 * 3600_000, dayStart, step)).toBe(
      dayStart + 23.5 * 3600_000,
    );
  });

  it('excludes slots intersecting occupancy and checks occupancy-boundary candidates', () => {
    // Занятость 10:00–12:00: слоты 09:00..11:30 пересекают её; первый свободный — 12:00.
    const slots = compute({ occupancy: [occ([38], 10, 0, 12, 0)] });
    const times = slots.map((slot) => slot.time);
    expect(times[0]).toBe('12:00');
    expect(times).toHaveLength(18);
    for (const blocked of ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30']) {
      expect(times).not.toContain(blocked);
    }
  });

  it('adds candidate «occupancy end» when it does not fall on the 30-minute grid', () => {
    // Занятость 10:15–12:15: кандидат «конец занятости» 12:15 валиден и не кратен 30 минутам.
    const slots = compute({ occupancy: [occ([38], 10, 15, 12, 15)] });
    const times = slots.map((slot) => slot.time);
    expect(times[0]).toBe('12:15');
    expect(times[1]).toBe('12:30');
    expect(times).toEqual([...times].sort());
    expect(times).not.toContain('12:00');
  });

  it('adds candidate «occupancy start − 150 min» when it is off-grid and fits the work interval', () => {
    // Занятость 15:15–16:15: 12:45 (15:15 − 2:30) и 16:15 — валидные кандидаты вне сетки 30 минут.
    const slots = compute({ occupancy: [occ([38], 15, 15, 16, 15)] });
    const times = slots.map((slot) => slot.time);
    expect(times).toContain('12:45');
    expect(times).toContain('16:15');
    expect(times).not.toContain('13:00');
    expect(times).not.toContain('15:30');
    expect(times).toEqual([...times].sort());
  });

  it('ignores occupancy of other resources', () => {
    const slots = compute({ occupancy: [occ([40, 42], 9, 0, 23, 0)] });
    expect(slots).toHaveLength(24);
  });

  it('treats touching boundaries as non-overlapping', () => {
    // Занятость [12:00, 13:00): слот [09:30, 12:00) касается её только границей и остаётся свободным.
    const slots = compute({ occupancy: [occ([38], 12, 0, 13, 0)] });
    const times = slots.map((slot) => slot.time);
    expect(times[0]).toBe('09:00');
    expect(times).toContain('09:30');
    expect(times).not.toContain('10:00');
    expect(times).toContain('13:00');
  });

  it('deduplicates valid starts across overlapping working intervals', () => {
    const slots = compute({
      workingIntervals: [
        { fromTs: moscowMs(9, 0) / 1000, toTs: moscowMs(12, 0) / 1000 },
        { fromTs: moscowMs(11, 0) / 1000, toTs: moscowMs(23, 0) / 1000 },
      ],
    });
    const times = slots.map((slot) => slot.time);
    expect(new Set(times).size).toBe(times.length);
    expect(times[0]).toBe('09:00');
    expect(times).toContain('11:00');
    expect(times[times.length - 1]).toBe('20:30');
  });

  it('supports slots crossing midnight when working interval allows it (edge 25)', () => {
    const next = addDays(DATE, 1);
    const overnight: WorkInterval[] = [
      {
        fromTs: moscowMs(22, 0) / 1000,
        toTs: moscowMs(1, 30, next) / 1000,
      },
    ];
    const withoutNextDayOccupancy = compute({ workingIntervals: overnight });
    expect(withoutNextDayOccupancy.map((slot) => slot.time)).toEqual(['22:00', '22:30', '23:00']);

    const withNextDayOccupancy = compute({
      workingIntervals: overnight,
      occupancy: [occ([38], 0, 0, 0, 30, next)],
    });
    expect(withNextDayOccupancy).toEqual([]);
  });
});
