import { describe, expect, it, vi } from 'vitest';
import type { BitrixClient } from '../api/bitrixClient';
import { BitrixApiError } from '../api/errors';
import { RESOURCE_IDS } from '../config';
import { getWorkingTimeWindow, zonedDateTimeToUtcMs } from '../domain/time';
import type { OccupancyInterval, WorkInterval } from '../domain/types';
import {
  DEFAULT_DATE,
  FIXED_NOW_MS,
  TEST_TZ,
  WORK_DATES,
  deferred,
  flushPromises,
  makeOccupancyInterval,
  makeRawResources,
  makeWorkingTime,
  occupancyDateTs,
} from '../test/fixtures';
import { ScheduleStore } from './ScheduleStore';

function makeFakeClient(overrides: Partial<BitrixClient> = {}): BitrixClient {
  return {
    getResources: vi.fn(async () => makeRawResources()),
    getAutoSelectionData: vi.fn(async () => ({ resourceId: 58, date: DEFAULT_DATE })),
    getWorkingTime: vi.fn(async () => makeWorkingTime(WORK_DATES)),
    getOccupancy: vi.fn(async () => [] as OccupancyInterval[]),
    ...overrides,
  };
}

function makeStore(client: BitrixClient) {
  const logger = { error: vi.fn() };
  const store = new ScheduleStore(client, { clock: () => FIXED_NOW_MS, logger });
  return { store, logger };
}

describe('ScheduleStore: initial load', () => {
  it('transitions LOADING -> READY and computes free slots for all 13 shields', async () => {
    const gate = deferred<OccupancyInterval[]>();
    const getOccupancy = vi.fn(async () => gate.promise);
    const client = makeFakeClient({ getOccupancy });
    const { store } = makeStore(client);

    const phases: string[] = [];
    const unsubscribe = store.subscribe(() => phases.push(store.getSnapshot().phase));

    store.start();
    expect(store.getSnapshot().phase).toBe('LOADING');
    expect(store.getSnapshot().dates).toEqual([]);
    expect(store.getSnapshot().slotSizeMin).toBe(150);

    await flushPromises();
    expect(getOccupancy).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().phase).toBe('LOADING');

    gate.resolve([]);
    await flushPromises();
    unsubscribe();

    const snapshot = store.getSnapshot();
    expect(snapshot.phase).toBe('READY');
    expect(phases).toContain('LOADING');
    expect(phases[phases.length - 1]).toBe('READY');
    expect(snapshot.selectedDate).toBe(DEFAULT_DATE);
    expect(snapshot.dates).toEqual(['2026-12-18', '2026-12-19', '2026-12-20']);
    expect(snapshot.resources.size).toBe(26);
    expect(snapshot.dateError).toBeNull();
    expect(snapshot.isEmpty).toBe(false);
    expect(snapshot.isDateLoading).toBe(false);
    expect(snapshot.timezone).toBe(TEST_TZ);
    expect(snapshot.today).toBe(DEFAULT_DATE);

    expect(client.getResources).toHaveBeenCalledWith(RESOURCE_IDS, expect.anything());
    expect(client.getAutoSelectionData).toHaveBeenCalledWith(RESOURCE_IDS, expect.anything());
    const window = getWorkingTimeWindow(DEFAULT_DATE, TEST_TZ);
    expect(client.getWorkingTime).toHaveBeenCalledWith(
      RESOURCE_IDS,
      window.fromTs,
      window.toTs,
      expect.anything(),
    );
    expect(client.getOccupancy).toHaveBeenCalledWith(
      RESOURCE_IDS,
      occupancyDateTs(DEFAULT_DATE),
      expect.anything(),
    );

    const shield1A = snapshot.slotsByResource.get(38) ?? [];
    expect(shield1A).toHaveLength(24);
    expect(shield1A[0]?.time).toBe('09:00');
    expect(shield1A[shield1A.length - 1]?.time).toBe('20:30');

    const shield13A = snapshot.slotsByResource.get(164) ?? [];
    expect(shield13A.map((slot) => slot.time)).toEqual([
      '17:00',
      '17:30',
      '18:00',
      '18:30',
      '19:00',
      '19:30',
      '20:00',
      '20:30',
    ]);

    // 24 ресурса щитов 1–12 × 24 слота + 2 ресурса щита 13 × 8 слотов
    expect(snapshot.totalSlots).toBe(24 * 24 + 2 * 8);
  });

  it('maps a failed initial request to ERROR, logs without PII, and retries the whole load', async () => {
    let resourceCalls = 0;
    const getResources = vi.fn(async (): Promise<unknown[]> => {
      resourceCalls += 1;
      if (resourceCalls === 1) {
        throw new BitrixApiError('network', 'getResources', 'нет сети');
      }
      return makeRawResources();
    });
    const client = makeFakeClient({ getResources });
    const { store, logger } = makeStore(client);

    store.start();
    await flushPromises();
    expect(store.getSnapshot().phase).toBe('ERROR');
    expect(store.getSnapshot().fatalError).toContain('getResources');
    expect(store.getSnapshot().dates).toEqual([]);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error.mock.calls[0]?.[0]).toContain('getResources');

    store.retryInitial();
    expect(store.getSnapshot().phase).toBe('LOADING');
    await flushPromises();
    expect(getResources).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot().phase).toBe('READY');
    expect(store.getSnapshot().fatalError).toBeNull();
    expect(store.getSnapshot().slotsByResource.get(38)).toHaveLength(24);
  });

  it('maps invalid getResources structure (no valid resources) to ERROR', async () => {
    const getResources = vi.fn(async () => [{ id: 999, slotSize: 150, slotRanges: [] }]);
    const client = makeFakeClient({ getResources });
    const { store } = makeStore(client);
    store.start();
    await flushPromises();
    expect(store.getSnapshot().phase).toBe('ERROR');
  });

  it('returns READY with all sections missing when getResources is empty (AC-15)', async () => {
    const client = makeFakeClient({ getResources: vi.fn(async () => []) });
    const { store } = makeStore(client);
    store.start();
    await flushPromises();
    const snapshot = store.getSnapshot();
    expect(snapshot.phase).toBe('READY');
    expect(snapshot.resources.size).toBe(0);
    expect(snapshot.slotsByResource.size).toBe(0);
    expect(snapshot.totalSlots).toBe(0);
    expect(snapshot.isEmpty).toBe(false);
    expect(snapshot.dates).toEqual(['2026-12-18', '2026-12-19', '2026-12-20']);
  });

  it('handles partial getResources: missing resources are absent, others have slots', async () => {
    const client = makeFakeClient({
      getResources: vi.fn(async () => makeRawResources({ excludedIds: [38, 40] })),
    });
    const { store } = makeStore(client);
    store.start();
    await flushPromises();
    const snapshot = store.getSnapshot();
    expect(snapshot.resources.size).toBe(24);
    expect(snapshot.resources.has(38)).toBe(false);
    expect(snapshot.slotsByResource.has(38)).toBe(false);
    expect(snapshot.slotsByResource.get(42)).toHaveLength(24);
    expect(snapshot.totalSlots).toBe(22 * 24 + 2 * 8);
  });

  it('derives EMPTY when there are no free slots on the selected date', async () => {
    const client = makeFakeClient({
      getWorkingTime: vi.fn(async () => ({}) as Record<string, WorkInterval[]>),
    });
    const { store } = makeStore(client);
    store.start();
    await flushPromises();
    const snapshot = store.getSnapshot();
    expect(snapshot.phase).toBe('READY');
    expect(snapshot.totalSlots).toBe(0);
    expect(snapshot.isEmpty).toBe(true);
    expect(snapshot.dates).toEqual([DEFAULT_DATE]);
  });

  it('loads occupancy of the next day when a working interval crosses midnight (edge 25)', async () => {
    const next = '2026-12-19';
    const work = makeWorkingTime(WORK_DATES);
    work['38'] = [
      {
        fromTs: zonedDateTimeToUtcMs(DEFAULT_DATE, 22, 0, TEST_TZ) / 1000,
        toTs: zonedDateTimeToUtcMs(next, 1, 30, TEST_TZ) / 1000,
      },
    ];
    const nextOcc = [makeOccupancyInterval([38], next, 0, 0, 0, 30)];
    const getOccupancy = vi.fn(async (_ids: readonly number[], dateTs: number) => {
      if (dateTs === occupancyDateTs(next)) return nextOcc;
      return [] as OccupancyInterval[];
    });
    const client = makeFakeClient({
      getWorkingTime: vi.fn(async () => work),
      getOccupancy,
    });
    const { store } = makeStore(client);
    store.start();
    await flushPromises();
    const snapshot = store.getSnapshot();
    expect(snapshot.phase).toBe('READY');
    expect(getOccupancy).toHaveBeenCalledTimes(2);
    expect(getOccupancy).toHaveBeenCalledWith(RESOURCE_IDS, occupancyDateTs(next), expect.anything());
    expect(snapshot.slotsByResource.get(38)).toEqual([]);

    // Занятость следующего дня закэширована: выбор 2026-12-19 не запрашивает getOccupancy повторно.
    const callsBefore = getOccupancy.mock.calls.length;
    store.selectDate(next);
    expect(store.getSnapshot().selectedDate).toBe(next);
    expect(store.getSnapshot().phase).toBe('READY');
    expect(getOccupancy.mock.calls.length).toBe(callsBefore);
  });
});

describe('ScheduleStore: date switching', () => {
  it('loads occupancy on date change, caches dates, and ignores stale responses', async () => {
    const gate19 = deferred<OccupancyInterval[]>();
    const gate20 = deferred<OccupancyInterval[]>();
    const getOccupancy = vi.fn(async (_ids: readonly number[], dateTs: number) => {
      if (dateTs === occupancyDateTs('2026-12-19')) return gate19.promise;
      if (dateTs === occupancyDateTs('2026-12-20')) return gate20.promise;
      return [] as OccupancyInterval[];
    });
    const client = makeFakeClient({ getOccupancy });
    const { store } = makeStore(client);
    store.start();
    await flushPromises();
    expect(store.getSnapshot().phase).toBe('READY');
    expect(getOccupancy).toHaveBeenCalledTimes(1);

    store.selectDate('2026-12-20');
    expect(store.getSnapshot().phase).toBe('DATE_LOADING');
    expect(store.getSnapshot().isDateLoading).toBe(true);
    expect(store.getSnapshot().selectedDate).toBe('2026-12-20');
    expect(store.getSnapshot().slotsByResource.size).toBe(0);
    await flushPromises();
    expect(getOccupancy).toHaveBeenCalledTimes(2);

    // Быстрое переключение: пока грузится 20.12, выбираем 19.12.
    store.selectDate('2026-12-19');
    expect(store.getSnapshot().phase).toBe('DATE_LOADING');
    expect(store.getSnapshot().selectedDate).toBe('2026-12-19');
    await flushPromises();
    expect(getOccupancy).toHaveBeenCalledTimes(3);
    expect(getOccupancy).toHaveBeenLastCalledWith(
      RESOURCE_IDS,
      occupancyDateTs('2026-12-19'),
      expect.anything(),
    );

    gate19.resolve([makeOccupancyInterval([38], '2026-12-19', 10, 0, 12, 0)]);
    await flushPromises();
    let snapshot = store.getSnapshot();
    expect(snapshot.phase).toBe('READY');
    expect(snapshot.selectedDate).toBe('2026-12-19');
    expect(snapshot.dateError).toBeNull();
    expect(snapshot.slotsByResource.get(38)?.[0]?.time).toBe('12:00');

    // Устаревший ответ для 20.12 не должен перетереть выбранную дату 19.12.
    gate20.resolve([]);
    await flushPromises();
    snapshot = store.getSnapshot();
    expect(snapshot.selectedDate).toBe('2026-12-19');
    expect(snapshot.phase).toBe('READY');
    expect(snapshot.slotsByResource.get(38)?.[0]?.time).toBe('12:00');

    // Ранее загруженная дата берётся из кэша без запроса getOccupancy.
    store.selectDate('2026-12-18');
    expect(store.getSnapshot().phase).toBe('READY');
    expect(store.getSnapshot().selectedDate).toBe('2026-12-18');
    expect(store.getSnapshot().slotsByResource.get(38)?.[0]?.time).toBe('09:00');
    expect(getOccupancy).toHaveBeenCalledTimes(3);

    store.selectDate('2026-12-19');
    expect(store.getSnapshot().phase).toBe('READY');
    expect(store.getSnapshot().slotsByResource.get(38)?.[0]?.time).toBe('12:00');
    expect(getOccupancy).toHaveBeenCalledTimes(3);
  });

  it('keeps scheme data and sets dateError on date load failure; retry requests the same date', async () => {
    let occupancyCalls = 0;
    const getOccupancy = vi.fn(async (): Promise<OccupancyInterval[]> => {
      occupancyCalls += 1;
      if (occupancyCalls === 2) {
        throw new BitrixApiError('network', 'getOccupancy', 'сбой сети');
      }
      return [];
    });
    const client = makeFakeClient({ getOccupancy });
    const { store, logger } = makeStore(client);
    store.start();
    await flushPromises();
    expect(store.getSnapshot().phase).toBe('READY');

    store.selectDate('2026-12-19');
    await flushPromises();
    let snapshot = store.getSnapshot();
    expect(snapshot.phase).toBe('READY');
    expect(snapshot.selectedDate).toBe('2026-12-19');
    expect(snapshot.dateError).toContain('getOccupancy');
    expect(snapshot.resources.size).toBe(26);
    expect(snapshot.dates.length).toBeGreaterThanOrEqual(3);
    expect(snapshot.slotsByResource.size).toBe(0);
    expect(snapshot.totalSlots).toBe(0);
    expect(snapshot.isEmpty).toBe(false);
    expect(logger.error).toHaveBeenCalled();

    store.retryDate();
    expect(store.getSnapshot().phase).toBe('DATE_LOADING');
    await flushPromises();
    snapshot = store.getSnapshot();
    expect(snapshot.phase).toBe('READY');
    expect(snapshot.dateError).toBeNull();
    expect(snapshot.selectedDate).toBe('2026-12-19');
    expect(snapshot.slotsByResource.get(38)).toHaveLength(24);
    expect(getOccupancy).toHaveBeenCalledTimes(3);

    // Ошибка снята, ранее загруженная дата доступна из кэша без нового запроса.
    store.selectDate('2026-12-18');
    expect(store.getSnapshot().phase).toBe('READY');
    expect(store.getSnapshot().dateError).toBeNull();
    expect(store.getSnapshot().selectedDate).toBe('2026-12-18');
    expect(getOccupancy).toHaveBeenCalledTimes(3);
  });

  it('reloads getWorkingTime for the month of a date outside the loaded window, then keeps occupancy cache', async () => {
    const farDate = '2027-03-10';
    const initialWork = makeWorkingTime([...WORK_DATES, farDate]);
    const getWorkingTime = vi.fn(async () => initialWork);
    const getOccupancy = vi.fn(async () => [] as OccupancyInterval[]);
    const client = makeFakeClient({ getWorkingTime, getOccupancy });
    const { store } = makeStore(client);
    store.start();
    await flushPromises();
    expect(store.getSnapshot().phase).toBe('READY');
    expect(store.getSnapshot().dates).toContain(farDate);
    expect(getWorkingTime).toHaveBeenCalledTimes(1);
    expect(getOccupancy).toHaveBeenCalledTimes(1);

    store.selectDate(farDate);
    await flushPromises();
    const marchWindow = getWorkingTimeWindow(farDate, TEST_TZ);
    expect(getWorkingTime).toHaveBeenCalledTimes(2);
    expect(getWorkingTime).toHaveBeenLastCalledWith(
      RESOURCE_IDS,
      marchWindow.fromTs,
      marchWindow.toTs,
      expect.anything(),
    );
    expect(getOccupancy).toHaveBeenLastCalledWith(
      RESOURCE_IDS,
      occupancyDateTs(farDate),
      expect.anything(),
    );
    expect(getOccupancy).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot().phase).toBe('READY');
    expect(store.getSnapshot().selectedDate).toBe(farDate);
    expect(store.getSnapshot().slotsByResource.get(38)?.[0]?.time).toBe('09:00');

    // Возврат на ранее загруженную дату: окно getWorkingTime перезагружается, но занятость из кэша.
    store.selectDate('2026-12-18');
    await flushPromises();
    expect(getWorkingTime).toHaveBeenCalledTimes(3);
    expect(getOccupancy).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot().phase).toBe('READY');
    expect(store.getSnapshot().selectedDate).toBe('2026-12-18');
    expect(store.getSnapshot().slotsByResource.get(38)?.[0]?.time).toBe('09:00');
  });

  it('does not apply a response for an aborted date request', async () => {
    const gate = deferred<OccupancyInterval[]>();
    const getOccupancy = vi.fn(async (_ids: readonly number[], dateTs: number) => {
      if (dateTs === occupancyDateTs('2026-12-19')) return gate.promise;
      return [] as OccupancyInterval[];
    });
    const client = makeFakeClient({ getOccupancy });
    const { store } = makeStore(client);
    store.start();
    await flushPromises();

    store.selectDate('2026-12-19');
    await flushPromises();
    store.dispose();
    gate.resolve([]);
    await flushPromises();
    // После dispose состояние не меняется
    expect(store.getSnapshot().selectedDate).toBe('2026-12-19');
    expect(store.getSnapshot().phase).toBe('DATE_LOADING');
  });
});
