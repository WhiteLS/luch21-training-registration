import { SLOT_START_MIN_GAP_MS, SLOT_STEP_MAX_MIN } from '../config';
import { formatTimeHHMM, getDayRangeMs, parseTimeToMinutes } from './time';
import type { FreeSlot, OccupancyInterval, WorkInterval } from './types';

export interface SlotComputationParams {
  readonly resourceId: number;
  /** Длительность слота, мин. */
  readonly slotSizeMin: number;
  readonly timezone: string;
  /** Выбранная дата в формате YYYY-MM-DD (в часовом поясе ресурса). */
  readonly date: string;
  readonly workingIntervals: readonly WorkInterval[];
  readonly occupancy: readonly OccupancyInterval[];
  readonly nowMs: number;
}

/**
 * Округление старта слота вверх до шага сетки после текущего момента.
 * Если до округлённого старта не больше 3 минут — берётся следующий шаг (spec §6.1).
 */
export function roundUpStartAfterNow(
  nowMs: number,
  dayStartMs: number,
  stepMs: number,
): number {
  const steps = Math.ceil((nowMs - dayStartMs) / stepMs);
  let candidate = dayStartMs + steps * stepMs;
  if (candidate <= nowMs) candidate += stepMs;
  if (candidate - nowMs <= SLOT_START_MIN_GAP_MS) candidate += stepMs;
  return candidate;
}

/**
 * Расчёт свободных слотов секции (алгоритм формы, spec §6.1).
 *
 * Шаг = min(slotSize, 30) мин, длительность = slotSize мин. Кандидаты строятся по рабочим
 * интервалам getWorkingTime в границах выбранного дня (в часовом поясе ресурса), прошедшие
 * старты исключаются. Слот валиден, если целиком лежит в рабочем интервале, начинается в
 * выбранный день, стартует позже now и не пересекает занятость ресурса. Если слот пересекает
 * занятость, дополнительно проверяются кандидаты «начало занятости − длительность слота» и
 * «конец занятости».
 */
export function computeSlotsForResource(params: SlotComputationParams): FreeSlot[] {
  const {
    resourceId,
    slotSizeMin,
    timezone,
    date,
    workingIntervals,
    occupancy,
    nowMs,
  } = params;

  if (!Number.isFinite(slotSizeMin) || slotSizeMin <= 0) return [];

  const stepMs = Math.min(slotSizeMin, SLOT_STEP_MAX_MIN) * 60_000;
  const durationMs = slotSizeMin * 60_000;
  const { startMs: dayStartMs, endMs: dayEndMs } = getDayRangeMs(date, timezone);

  const occupied = occupancy
    .filter((item) => item.resourcesIds.includes(resourceId))
    .map((item) => ({ from: item.fromTs * 1000, to: item.toTs * 1000 }))
    .filter((item) => Number.isFinite(item.from) && Number.isFinite(item.to) && item.to > item.from);

  const overlapping = (start: number, end: number) =>
    occupied.filter((item) => start < item.to && end > item.from);

  const isCandidateValid = (start: number, workFrom: number, workTo: number): boolean => {
    if (!Number.isFinite(start)) return false;
    if (start <= nowMs) return false;
    if (start < dayStartMs || start >= dayEndMs) return false;
    const end = start + durationMs;
    if (start < workFrom || end > workTo) return false;
    return overlapping(start, end).length === 0;
  };

  const starts = new Set<number>();

  for (const interval of workingIntervals) {
    const workFrom = interval.fromTs * 1000;
    const workTo = interval.toTs * 1000;
    if (!Number.isFinite(workFrom) || !Number.isFinite(workTo) || workTo <= workFrom) continue;
    if (workTo <= dayStartMs || workFrom >= dayEndMs) continue;

    const baseStart = Math.max(workFrom, dayStartMs);
    let cursor: number;
    if (baseStart <= nowMs) {
      cursor = Math.max(roundUpStartAfterNow(nowMs, dayStartMs, stepMs), baseStart);
    } else {
      cursor = baseStart;
    }

    const limit = Math.min(workTo, dayEndMs);
    for (let start = cursor; start < limit; start += stepMs) {
      const end = start + durationMs;
      const overlaps = overlapping(start, end);
      if (overlaps.length === 0) {
        if (isCandidateValid(start, workFrom, workTo)) {
          starts.add(start);
        }
      } else {
        for (const item of overlaps) {
          for (const candidate of [item.from - durationMs, item.to]) {
            if (isCandidateValid(candidate, workFrom, workTo)) {
              starts.add(candidate);
            }
          }
        }
      }
    }
  }

  return [...starts]
    .sort((left, right) => left - right)
    .map((startMs) => ({ startMs, time: formatTimeHHMM(startMs, timezone) }));
}

/**
 * Оставляет слоты, время начала которых отличается от targetTime не более чем на windowMin
 * минут (границы включительно). При некорректном targetTime возвращает слоты без фильтрации.
 */
export function filterSlotsByTimeWindow(
  slots: readonly FreeSlot[],
  targetTime: string,
  windowMin: number,
): FreeSlot[] {
  const targetMinutes = parseTimeToMinutes(targetTime);
  if (targetMinutes === null || !Number.isFinite(windowMin) || windowMin < 0) {
    return [...slots];
  }
  return slots.filter((slot) => {
    const slotMinutes = parseTimeToMinutes(slot.time);
    return slotMinutes !== null && Math.abs(slotMinutes - targetMinutes) <= windowMin;
  });
}
