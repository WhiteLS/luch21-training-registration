import { RESOURCE_IDS } from '../config';
import { addDays, dateStartSeconds, zonedDateTimeToUtcMs } from '../domain/time';
import type { OccupancyInterval, WorkInterval } from '../domain/types';

export const TEST_TZ = 'Europe/Moscow';
export const DEFAULT_DATE = '2026-12-18';
/** 18.12.2026 08:00 МСК — до открытия слотов (первый слот 09:00). */
export const FIXED_NOW_MS = Date.UTC(2026, 11, 18, 5, 0, 0);
export const WORK_DATES = ['2026-12-18', '2026-12-19', '2026-12-20'] as const;

export interface RawResourceFixture {
  readonly id: number;
  readonly name: string;
  readonly typeName: string;
  readonly slotSize: number;
  readonly slotRanges: readonly {
    readonly from: number;
    readonly to: number;
    readonly timezone: string;
    readonly weekDays: readonly string[];
  }[];
}

export interface RawResourcesOptions {
  readonly slotSize?: number;
  readonly excludedIds?: readonly number[];
}

export function makeRawResources(options: RawResourcesOptions = {}): RawResourceFixture[] {
  const excluded = new Set(options.excludedIds ?? []);
  const slotSize = options.slotSize ?? 150;
  return RESOURCE_IDS.filter((id) => !excluded.has(id)).map((id) => ({
    id,
    name: `resource-${id}`,
    typeName: 'Щит',
    slotSize,
    slotRanges: [
      {
        from: id === 164 || id === 168 ? 1020 : 540,
        to: 1380,
        timezone: TEST_TZ,
        weekDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      },
    ],
  }));
}

export function workIntervalForDate(date: string, resourceId: number): WorkInterval {
  const isShield13 = resourceId === 164 || resourceId === 168;
  const fromHour = isShield13 ? 17 : 9;
  return {
    fromTs: Math.floor(zonedDateTimeToUtcMs(date, fromHour, 0, TEST_TZ) / 1000),
    toTs: Math.floor(zonedDateTimeToUtcMs(date, 23, 0, TEST_TZ) / 1000),
  };
}

export interface WorkingTimeOptions {
  readonly emptyResourceIds?: readonly number[];
  readonly excludedResourceIds?: readonly number[];
}

export function makeWorkingTime(
  dates: readonly string[],
  options: WorkingTimeOptions = {},
): Record<string, WorkInterval[]> {
  const empty = new Set(options.emptyResourceIds ?? []);
  const excluded = new Set(options.excludedResourceIds ?? []);
  const result: Record<string, WorkInterval[]> = {};
  for (const id of RESOURCE_IDS) {
    if (excluded.has(id)) continue;
    if (empty.has(id)) {
      result[String(id)] = [];
      continue;
    }
    result[String(id)] = dates.map((date) => workIntervalForDate(date, id));
  }
  return result;
}

export function makeOccupancyInterval(
  resourceIds: readonly number[],
  date: string,
  fromHour: number,
  fromMinute: number,
  toHour: number,
  toMinute: number,
): OccupancyInterval {
  return {
    resourcesIds: [...resourceIds],
    fromTs: Math.floor(zonedDateTimeToUtcMs(date, fromHour, fromMinute, TEST_TZ) / 1000),
    toTs: Math.floor(zonedDateTimeToUtcMs(date, toHour, toMinute, TEST_TZ) / 1000),
  };
}

export function occupancyDateTs(date: string): number {
  return dateStartSeconds(date, TEST_TZ);
}

export function nextDay(date: string): string {
  return addDays(date, 1);
}

export interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason?: unknown) => void;
}

export function deferred<T>(): Deferred<T> {
  let resolveFn: ((value: T) => void) | undefined;
  let rejectFn: ((reason?: unknown) => void) | undefined;
  const promise = new Promise<T>((resolve, reject) => {
    resolveFn = resolve;
    rejectFn = reject;
  });
  return {
    promise,
    resolve: (value: T) => resolveFn?.(value),
    reject: (reason?: unknown) => rejectFn?.(reason),
  };
}

export async function flushPromises(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}
