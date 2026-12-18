import { dateInTimeZone, enumerateDatesInclusive, isValidDateString } from './time';
import type { WorkInterval } from './types';

/**
 * Даты переключателя: дни (в часовом поясе клуба) из рабочих интервалов getWorkingTime
 * не раньше today ∪ дата по умолчанию из getAutoSelectionData; сортировка по возрастанию.
 */
export function deriveDateOptions(
  workingIntervalsByResource: Iterable<readonly WorkInterval[]>,
  timezone: string,
  today: string,
  defaultDate: string,
): string[] {
  const dates = new Set<string>();
  if (isValidDateString(defaultDate)) {
    dates.add(defaultDate);
  }

  for (const intervals of workingIntervalsByResource) {
    for (const interval of intervals) {
      if (!interval) continue;
      if (!Number.isFinite(interval.fromTs) || !Number.isFinite(interval.toTs)) continue;
      if (interval.toTs <= interval.fromTs) continue;
      const fromMs = interval.fromTs * 1000;
      const toMs = interval.toTs * 1000;
      const startDate = dateInTimeZone(fromMs, timezone);
      const endDate = dateInTimeZone(Math.max(fromMs, toMs - 1), timezone);
      for (const date of enumerateDatesInclusive(startDate, endDate, 62)) {
        if (date >= today) {
          dates.add(date);
        }
      }
    }
  }

  return [...dates].sort();
}
