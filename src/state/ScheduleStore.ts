import type { BitrixClient } from '../api/bitrixClient';
import { BitrixApiError } from '../api/errors';
import {
  CLUB_TIMEZONE,
  FALLBACK_SLOT_SIZE_MIN,
  RESOURCE_IDS,
} from '../config';
import { deriveDateOptions } from '../domain/dates';
import { InvalidResponseError } from '../domain/errors';
import { getPrimaryResource, getResourceTimeZone, parseResources } from '../domain/resources';
import { computeSlotsForResource } from '../domain/slots';
import {
  addDays,
  dateInTimeZone,
  dateStartSeconds,
  getDayRangeMs,
  getWorkingTimeWindow,
  isValidDateString,
} from '../domain/time';
import type {
  FreeSlot,
  OccupancyInterval,
  ResourceInfo,
  WorkInterval,
} from '../domain/types';

export type SchedulePhase = 'LOADING' | 'ERROR' | 'DATE_LOADING' | 'READY';

export interface ScheduleSnapshot {
  readonly phase: SchedulePhase;
  readonly fatalError: string | null;
  readonly dateError: string | null;
  readonly resources: ReadonlyMap<number, ResourceInfo>;
  readonly selectedDate: string;
  readonly dates: readonly string[];
  readonly slotsByResource: ReadonlyMap<number, readonly FreeSlot[]>;
  readonly totalSlots: number;
  readonly slotSizeMin: number;
  readonly timezone: string;
  readonly today: string;
  readonly isEmpty: boolean;
  readonly isDateLoading: boolean;
}

export interface ScheduleStoreOptions {
  readonly clock?: () => number;
  readonly logger?: Pick<Console, 'error'>;
}

function describeFailure(error: unknown): string {
  if (error instanceof BitrixApiError) {
    return error.code !== undefined
      ? `${error.method}: ${error.message} (code ${error.code})`
      : `${error.method}: ${error.message}`;
  }
  if (error instanceof InvalidResponseError) {
    return `${error.context}: ${error.message}`;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return 'неизвестная ошибка';
}

function isAborted(error: unknown): boolean {
  return error instanceof BitrixApiError && error.kind === 'aborted';
}

function toWorkMap(raw: Record<string, WorkInterval[]>): Map<number, WorkInterval[]> {
  const map = new Map<number, WorkInterval[]>();
  for (const id of RESOURCE_IDS) {
    map.set(id, []);
  }
  for (const [key, intervals] of Object.entries(raw)) {
    const id = Number(key);
    if (Number.isInteger(id) && map.has(id)) {
      map.set(id, intervals);
    }
  }
  return map;
}

function mapNeedsNextDayOccupancy(
  workMap: ReadonlyMap<number, readonly WorkInterval[]>,
  date: string,
  timezone: string,
): boolean {
  const { endMs: dayEndMs } = getDayRangeMs(date, timezone);
  for (const intervals of workMap.values()) {
    for (const item of intervals) {
      const fromMs = item.fromTs * 1000;
      const toMs = item.toTs * 1000;
      if (fromMs < dayEndMs && toMs > dayEndMs) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Хранилище состояния страницы «Обзор расписания» без привязки к React.
 * Управляет первичной загрузкой, переключением дат, кэшем занятости в памяти и расчётом слотов.
 */
export class ScheduleStore {
  private readonly client: BitrixClient;
  private readonly clock: () => number;
  private readonly logger: Pick<Console, 'error'>;

  private readonly listeners = new Set<() => void>();
  private snapshot: ScheduleSnapshot;

  private phase: SchedulePhase = 'LOADING';
  private fatalError: string | null = null;
  private dateError: string | null = null;
  private resources = new Map<number, ResourceInfo>();
  private workingTime = new Map<number, WorkInterval[]>();
  private workingWindow: ReturnType<typeof getWorkingTimeWindow> | null = null;
  private defaultDate = '';
  private selectedDate = '';
  private occupancyByDate = new Map<string, OccupancyInterval[]>();
  private dates: string[] = [];
  private today = '';
  private timezone: string = CLUB_TIMEZONE;
  private slotSizeMin: number = FALLBACK_SLOT_SIZE_MIN;
  private snapshotNowMs = 0;
  private slotsByResource = new Map<number, FreeSlot[]>();
  private totalSlots = 0;

  private initToken = 0;
  private dateToken = 0;
  private initAbort: AbortController | null = null;
  private dateAbort: AbortController | null = null;
  private stopped = false;

  constructor(client: BitrixClient, options: ScheduleStoreOptions = {}) {
    this.client = client;
    this.clock = options.clock ?? Date.now;
    this.logger = options.logger ?? console;
    this.snapshot = this.buildSnapshot();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): ScheduleSnapshot => this.snapshot;

  /** Запуск первичной загрузки; также используется кнопкой «Повторить» в состоянии ERROR. */
  start = (): void => {
    this.stopped = false;
    this.initToken += 1;
    const token = this.initToken;
    this.dateToken += 1;

    this.initAbort?.abort();
    this.dateAbort?.abort();
    const abort = new AbortController();
    this.initAbort = abort;

    this.phase = 'LOADING';
    this.fatalError = null;
    this.dateError = null;
    this.resources = new Map();
    this.workingTime = new Map();
    this.workingWindow = null;
    this.defaultDate = '';
    this.selectedDate = '';
    this.occupancyByDate = new Map();
    this.dates = [];
    this.today = '';
    this.timezone = CLUB_TIMEZONE;
    this.slotSizeMin = FALLBACK_SLOT_SIZE_MIN;
    this.snapshotNowMs = 0;
    this.slotsByResource = new Map();
    this.totalSlots = 0;
    this.publish();

    void this.loadInitial(token, abort.signal);
  };

  retryInitial = (): void => {
    this.start();
  };

  /** Остановка фоновых запросов при размонтировании компонента. */
  dispose = (): void => {
    this.stopped = true;
    this.initToken += 1;
    this.dateToken += 1;
    this.initAbort?.abort();
    this.initAbort = null;
    this.dateAbort?.abort();
    this.dateAbort = null;
  };

  selectDate = (date: string): void => {
    if (this.phase !== 'READY' && this.phase !== 'DATE_LOADING') return;
    if (!isValidDateString(date)) return;
    if (date === this.selectedDate && this.dateError === null) return;
    this.startDateLoad(date);
  };

  retryDate = (): void => {
    if (this.phase !== 'READY' || this.dateError === null || !this.selectedDate) return;
    if (!isValidDateString(this.selectedDate)) return;
    this.startDateLoad(this.selectedDate);
  };

  private startDateLoad(date: string): void {
    this.dateToken += 1;
    const token = this.dateToken;
    this.dateAbort?.abort();
    const abort = new AbortController();
    this.dateAbort = abort;

    this.selectedDate = date;
    this.dateError = null;

    if (this.canUseCache(date)) {
      this.commitReady(date, this.clock());
      return;
    }

    this.phase = 'DATE_LOADING';
    this.dates = this.buildDates(date);
    this.slotsByResource = new Map();
    this.totalSlots = 0;
    this.publish();

    void this.loadDate(date, token, abort.signal);
  }

  private isCurrentInit(token: number): boolean {
    return !this.stopped && token === this.initToken;
  }

  private isCurrentDate(token: number): boolean {
    return !this.stopped && token === this.dateToken;
  }

  private async loadInitial(token: number, signal: AbortSignal): Promise<void> {
    try {
      const [rawResources, selection] = await Promise.all([
        this.client.getResources(RESOURCE_IDS, signal),
        this.client.getAutoSelectionData(RESOURCE_IDS, signal),
      ]);
      if (!this.isCurrentInit(token)) return;

      const resources = parseResources(rawResources, this.logger);
      if (rawResources.length > 0 && resources.size === 0) {
        throw new InvalidResponseError('getResources', 'в ответе нет ни одного корректного ресурса');
      }
      if (!selection || typeof selection.date !== 'string' || !isValidDateString(selection.date)) {
        throw new InvalidResponseError('getAutoSelectionData', 'некорректная дата по умолчанию');
      }

      const defaultDate = selection.date;
      const primary = getPrimaryResource(resources);
      const timezone = primary ? getResourceTimeZone(primary) : CLUB_TIMEZONE;
      const slotSizeMin = primary ? primary.slotSize : FALLBACK_SLOT_SIZE_MIN;
      const now = this.clock();
      const today = dateInTimeZone(now, timezone);
      const window = getWorkingTimeWindow(defaultDate, timezone);
      const defaultDateTs = dateStartSeconds(defaultDate, timezone);

      const [workRaw, occupancy] = await Promise.all([
        this.client.getWorkingTime(RESOURCE_IDS, window.fromTs, window.toTs, signal),
        this.client.getOccupancy(RESOURCE_IDS, defaultDateTs, signal),
      ]);
      if (!this.isCurrentInit(token)) return;

      const workMap = toWorkMap(workRaw);
      const occupancyByDate = new Map<string, OccupancyInterval[]>();
      occupancyByDate.set(defaultDate, occupancy);

      if (mapNeedsNextDayOccupancy(workMap, defaultDate, timezone)) {
        const nextDate = addDays(defaultDate, 1);
        const nextOccupancy = await this.client.getOccupancy(
          RESOURCE_IDS,
          dateStartSeconds(nextDate, timezone),
          signal,
        );
        if (!this.isCurrentInit(token)) return;
        occupancyByDate.set(nextDate, nextOccupancy);
      }

      this.resources = resources;
      this.timezone = timezone;
      this.slotSizeMin = slotSizeMin;
      this.today = today;
      this.defaultDate = defaultDate;
      this.workingTime = workMap;
      this.workingWindow = window;
      this.occupancyByDate = occupancyByDate;

      this.commitReady(defaultDate, this.clock());
    } catch (error) {
      if (!this.isCurrentInit(token)) return;
      if (isAborted(error)) return;
      this.logFailure('ошибка первичной загрузки', error);
      this.phase = 'ERROR';
      this.fatalError = describeFailure(error);
      this.dateError = null;
      this.slotsByResource = new Map();
      this.totalSlots = 0;
      this.publish();
    }
  }

  private async loadDate(date: string, token: number, signal: AbortSignal): Promise<void> {
    try {
      if (!this.isDateCoveredByWindow(date)) {
        const window = getWorkingTimeWindow(date, this.timezone);
        const workRaw = await this.client.getWorkingTime(
          RESOURCE_IDS,
          window.fromTs,
          window.toTs,
          signal,
        );
        if (!this.isCurrentDate(token)) return;
        this.workingTime = toWorkMap(workRaw);
        this.workingWindow = window;
      }

      if (this.canUseCache(date)) {
        if (!this.isCurrentDate(token)) return;
        this.commitReady(date, this.clock());
        return;
      }

      const nextDate = addDays(date, 1);
      const needsNext = mapNeedsNextDayOccupancy(this.workingTime, date, this.timezone);
      const cachedCurrent = this.occupancyByDate.get(date);
      const cachedNext = this.occupancyByDate.get(nextDate);

      const currentPromise = cachedCurrent
        ? Promise.resolve(cachedCurrent)
        : this.client.getOccupancy(
            RESOURCE_IDS,
            dateStartSeconds(date, this.timezone),
            signal,
          );
      const nextPromise = needsNext
        ? cachedNext
          ? Promise.resolve(cachedNext)
          : this.client.getOccupancy(
              RESOURCE_IDS,
              dateStartSeconds(nextDate, this.timezone),
              signal,
            )
        : Promise.resolve(undefined);

      const [currentOccupancy, nextOccupancy] = await Promise.all([currentPromise, nextPromise]);
      if (!this.isCurrentDate(token)) return;

      const newCache = new Map(this.occupancyByDate);
      newCache.set(date, currentOccupancy);
      if (needsNext && nextOccupancy) {
        newCache.set(nextDate, nextOccupancy);
      }
      this.occupancyByDate = newCache;

      this.commitReady(date, this.clock());
    } catch (error) {
      if (!this.isCurrentDate(token)) return;
      if (isAborted(error)) return;
      this.logFailure(`ошибка загрузки даты ${date}`, error);
      this.phase = 'READY';
      this.dateError = describeFailure(error);
      this.slotsByResource = new Map();
      this.totalSlots = 0;
      this.dates = this.buildDates(date);
      this.publish();
    }
  }

  private isDateCoveredByWindow(date: string): boolean {
    if (!this.workingWindow) return false;
    return date >= this.workingWindow.fromDate && date <= this.workingWindow.toDate;
  }

  private needsNextDayOccupancy(date: string): boolean {
    return mapNeedsNextDayOccupancy(this.workingTime, date, this.timezone);
  }

  private canUseCache(date: string): boolean {
    if (!this.isDateCoveredByWindow(date)) return false;
    if (!this.occupancyByDate.has(date)) return false;
    if (this.needsNextDayOccupancy(date) && !this.occupancyByDate.has(addDays(date, 1))) {
      return false;
    }
    return true;
  }

  private buildDates(selectedDate: string): string[] {
    if (!this.defaultDate) return selectedDate ? [selectedDate] : [];
    const dates = deriveDateOptions(
      this.workingTime.values(),
      this.timezone,
      this.today,
      this.defaultDate,
    );
    if (
      selectedDate &&
      isValidDateString(selectedDate) &&
      !dates.includes(selectedDate)
    ) {
      dates.push(selectedDate);
      dates.sort();
    }
    return dates;
  }

  private commitReady(date: string, nowMs: number): void {
    this.selectedDate = date;
    this.phase = 'READY';
    this.dateError = null;
    this.snapshotNowMs = nowMs;
    this.dates = this.buildDates(date);

    const slotsByResource = new Map<number, FreeSlot[]>();
    const nextDate = addDays(date, 1);
    const currentOccupancy = this.occupancyByDate.get(date) ?? [];
    const nextOccupancy = this.occupancyByDate.get(nextDate) ?? [];
    const occupancy =
      nextOccupancy.length > 0 ? [...currentOccupancy, ...nextOccupancy] : currentOccupancy;

    let total = 0;
    for (const [resourceId, resource] of this.resources) {
      const intervals = this.workingTime.get(resourceId) ?? [];
      const slots = computeSlotsForResource({
        resourceId,
        slotSizeMin: resource.slotSize,
        timezone: getResourceTimeZone(resource),
        date,
        workingIntervals: intervals,
        occupancy,
        nowMs: this.snapshotNowMs,
      });
      slotsByResource.set(resourceId, slots);
      total += slots.length;
    }

    this.slotsByResource = slotsByResource;
    this.totalSlots = total;
    this.publish();
  }

  private buildSnapshot(): ScheduleSnapshot {
    return {
      phase: this.phase,
      fatalError: this.fatalError,
      dateError: this.dateError,
      resources: new Map(this.resources),
      selectedDate: this.selectedDate,
      dates: [...this.dates],
      slotsByResource: new Map<number, readonly FreeSlot[]>(this.slotsByResource),
      totalSlots: this.totalSlots,
      slotSizeMin: this.slotSizeMin,
      timezone: this.timezone,
      today: this.today,
      isEmpty:
        this.phase === 'READY' &&
        this.dateError === null &&
        this.resources.size > 0 &&
        this.totalSlots === 0,
      isDateLoading: this.phase === 'DATE_LOADING',
    };
  }

  private publish(): void {
    this.snapshot = this.buildSnapshot();
    for (const listener of [...this.listeners]) {
      listener();
    }
  }

  private logFailure(context: string, error: unknown): void {
    this.logger.error(`[LUCH21] ${context}: ${describeFailure(error)}`);
  }
}
