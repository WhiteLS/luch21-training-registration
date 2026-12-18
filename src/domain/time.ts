import { CLUB_TIMEZONE } from '../config';

export interface ZonedParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone || typeof timeZone !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function isValidDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = splitDate(value);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function splitDate(date: string): [number, number, number] {
  return [Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10))];
}

export function formatUtcDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function getZonedParts(epochMs: number, timeZone: string): ZonedParts {
  const parts = getFormatter(timeZone).formatToParts(new Date(epochMs));
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const part of parts) {
    if (part.type === 'year') year = Number(part.value);
    else if (part.type === 'month') month = Number(part.value);
    else if (part.type === 'day') day = Number(part.value);
    else if (part.type === 'hour') hour = Number(part.value) % 24;
    else if (part.type === 'minute') minute = Number(part.value);
    else if (part.type === 'second') second = Number(part.value);
  }
  return { year, month, day, hour, minute, second };
}

/** Смещение часового пояса (локальное время − UTC) в мс на заданный момент. */
export function getTimeZoneOffsetMs(epochMs: number, timeZone: string): number {
  const parts = getZonedParts(epochMs, timeZone);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  const truncated = Math.floor(epochMs / 1000) * 1000;
  return asUtc - truncated;
}

/** Момент UTC (мс), когда в часовом поясе наступает указанная дата и время. */
export function zonedDateTimeToUtcMs(
  date: string,
  hour: number,
  minute: number,
  timeZone: string,
): number {
  const [year, month, day] = splitDate(date);
  const wallUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const offset1 = getTimeZoneOffsetMs(wallUtc, timeZone);
  let result = wallUtc - offset1;
  const offset2 = getTimeZoneOffsetMs(result, timeZone);
  if (offset2 !== offset1) {
    result = wallUtc - offset2;
  }
  return result;
}

export interface DayRangeMs {
  readonly startMs: number;
  readonly endMs: number;
}

/** Границы дня [00:00, 24:00) указанной даты в часовом поясе. */
export function getDayRangeMs(date: string, timeZone: string): DayRangeMs {
  const nextDate = addDays(date, 1);
  return {
    startMs: zonedDateTimeToUtcMs(date, 0, 0, timeZone),
    endMs: zonedDateTimeToUtcMs(nextDate, 0, 0, timeZone),
  };
}

export function dateInTimeZone(epochMs: number, timeZone: string): string {
  const parts = getZonedParts(epochMs, timeZone);
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

export function formatTimeHHMM(epochMs: number, timeZone: string): string {
  const parts = getZonedParts(epochMs, timeZone);
  return `${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

/** Разбор времени «ЧЧ:ММ» в минуты от полуночи; null для некорректного значения. */
export function parseTimeToMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function isValidTimeHHMM(value: string): boolean {
  return parseTimeToMinutes(value) !== null;
}

/** Время «ЧЧ:ММ» корректно и кратно шагу stepMin минут (например, 30 → только :00 и :30). */
export function isTimeOnStep(value: string, stepMin: number): boolean {
  const minutes = parseTimeToMinutes(value);
  if (minutes === null || !Number.isInteger(stepMin) || stepMin <= 0) return false;
  return minutes % stepMin === 0;
}

/**
 * Список времён «ЧЧ:ММ» от fromTime до toTime включительно с шагом stepMin минут.
 * Границы и шаг должны быть кратны шагу на сетке суток (например, 09:00, 20:30, шаг 30).
 */
export function listTimesInRange(fromTime: string, toTime: string, stepMin: number): string[] {
  const from = parseTimeToMinutes(fromTime);
  const to = parseTimeToMinutes(toTime);
  if (from === null || to === null || from > to) return [];
  if (!Number.isInteger(stepMin) || stepMin <= 0) return [];
  if (from % stepMin !== 0 || to % stepMin !== 0) return [];
  const result: string[] = [];
  for (let minutes = from; minutes <= to; minutes += stepMin) {
    result.push(`${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`);
  }
  return result;
}

export function addDays(date: string, delta: number): string {
  const [year, month, day] = splitDate(date);
  const value = new Date(Date.UTC(year, month - 1, day));
  value.setUTCDate(value.getUTCDate() + delta);
  return formatUtcDate(value);
}

export function addMonthsToFirstDay(date: string, deltaMonths: number): string {
  const [year, month] = splitDate(date);
  return formatUtcDate(new Date(Date.UTC(year, month - 1 + deltaMonths, 1)));
}

/** Перечисление дат ISO (YYYY-MM-DD) включительно от from до to. */
export function enumerateDatesInclusive(from: string, to: string, limit = 400): string[] {
  if (!isValidDateString(from) || !isValidDateString(to) || from > to) return [];
  const result: string[] = [];
  let current = from;
  while (current <= to && result.length < limit) {
    result.push(current);
    current = addDays(current, 1);
  }
  return result;
}

export function formatDateDots(date: string): string {
  const [, month, day] = splitDate(date);
  return `${pad2(day)}.${pad2(month)}.${date.slice(0, 4)}`;
}

const WEEKDAYS_RU = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'] as const;

/** Подпись кнопки-таблетки даты: «Пн, 18.12». */
export function formatDatePill(date: string): string {
  const [year, month, day] = splitDate(date);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${WEEKDAYS_RU[weekday]}, ${pad2(day)}.${pad2(month)}`;
}

export function todayInTimeZone(nowMs: number, timeZone: string = CLUB_TIMEZONE): string {
  return dateInTimeZone(nowMs, timeZone);
}

export interface WorkingTimeWindow {
  /** Месяц, для которого запрошено окно (YYYY-MM). */
  readonly month: string;
  /** Первая дата окна: последний день предыдущего месяца (YYYY-MM-DD). */
  readonly fromDate: string;
  /** Последняя дата окна: 2-е число следующего месяца (YYYY-MM-DD). */
  readonly toDate: string;
  /** Начало окна, Unix-время в секундах. */
  readonly fromTs: number;
  /** Конец окна, Unix-время в секундах. */
  readonly toTs: number;
}

/**
 * Окно getWorkingTime «как в форме»: с последнего дня предыдущего месяца по 2-е число следующего
 * месяца включительно для месяца даты date.
 */
export function getWorkingTimeWindow(date: string, timeZone: string): WorkingTimeWindow {
  const month = date.slice(0, 7);
  const monthStart = `${month}-01`;
  const fromDate = addDays(monthStart, -1);
  const nextMonthStart = addMonthsToFirstDay(monthStart, 1);
  const toDate = `${nextMonthStart.slice(0, 7)}-02`;
  const fromMs = zonedDateTimeToUtcMs(fromDate, 0, 0, timeZone);
  const toRange = getDayRangeMs(toDate, timeZone);
  return {
    month,
    fromDate,
    toDate,
    fromTs: Math.floor(fromMs / 1000),
    toTs: Math.floor(toRange.endMs / 1000) - 1,
  };
}

/** Unix-время (секунды) начала даты в часовом поясе — параметр dateTs для getOccupancy. */
export function dateStartSeconds(date: string, timeZone: string): number {
  return Math.floor(getDayRangeMs(date, timeZone).startMs / 1000);
}
