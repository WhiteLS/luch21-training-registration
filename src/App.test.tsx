import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { BitrixClient } from './api/bitrixClient';
import { BitrixApiError } from './api/errors';
import { CRM_FORM_URL, RESOURCE_IDS, TEXT } from './config';
import { DEFAULT_ROOM_LAYOUT } from './domain/layout';
import type { OccupancyInterval, SectionIndex, WorkInterval } from './domain/types';
import {
  DEFAULT_DATE,
  FIXED_NOW_MS,
  WORK_DATES,
  deferred,
  flushPromises,
  makeOccupancyInterval,
  makeRawResources,
  makeWorkingTime,
  occupancyDateTs,
} from './test/fixtures';

const initialOpenDescriptor = Object.getOwnPropertyDescriptor(window, 'open');

function makeClient(overrides: Partial<BitrixClient> = {}): BitrixClient {
  return {
    getResources: vi.fn(async () => makeRawResources()),
    getAutoSelectionData: vi.fn(async () => ({ resourceId: 58, date: DEFAULT_DATE })),
    getWorkingTime: vi.fn(async () => makeWorkingTime(WORK_DATES)),
    getOccupancy: vi.fn(async () => [] as OccupancyInterval[]),
    ...overrides,
  };
}

function stubOpen() {
  const openSpy = vi.fn(() => null);
  Object.defineProperty(window, 'open', { value: openSpy, configurable: true, writable: true });
  return openSpy;
}

function stubClipboard(writeText: (text: string) => Promise<void>): void {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
}

function renderApp(client: BitrixClient, clock: () => number = () => FIXED_NOW_MS) {
  return render(<App scheduleClient={client} clock={clock} />);
}

async function waitReady(): Promise<void> {
  await screen.findByRole('button', { name: 'Пт, 18.12' });
  await waitFor(() => {
    expect(screen.queryByText(TEXT.loading)).not.toBeInTheDocument();
  });
}

function sectionGroup(shieldNumber: number, index: SectionIndex): HTMLElement {
  return screen.getByRole('group', { name: `Щит ${shieldNumber}, секция ${index}` });
}

function chipTimes(group: HTMLElement): string[] {
  return within(group)
    .getAllByRole('button')
    .map((button) => (button.textContent ?? '').trim());
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => DEFAULT_ROOM_LAYOUT,
    })) as unknown as typeof fetch,
  );
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (initialOpenDescriptor) {
    Object.defineProperty(window, 'open', initialOpenDescriptor);
  } else {
    delete (window as unknown as { open?: unknown }).open;
  }
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
});

describe('App: загрузка и отображение расписания', () => {
  it('показывает LOADING с текстом и скелетоном, затем READY со схемой, датами и слотами (AC-1, AC-2, AC-4)', async () => {
    const gate = deferred<OccupancyInterval[]>();
    const getOccupancy = vi.fn(async () => gate.promise);
    const client = makeClient({ getOccupancy });
    renderApp(client);

    expect(screen.getByText(TEXT.loading)).toBeInTheDocument();
    expect(screen.getByAltText(TEXT.planAlt)).toBeInTheDocument();
    expect(document.querySelectorAll('[data-skeleton-chip]').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Пт, 18.12' })).not.toBeInTheDocument();

    await act(async () => {
      gate.resolve([]);
    });
    await waitReady();

    expect(getOccupancy).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(TEXT.loading)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(TEXT.title);
    expect(screen.getByText(TEXT.subtitle)).toBeInTheDocument();
    expect(
      screen.getByText('Время клуба (МСК) · длительность слота 2,5 часа'),
    ).toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'Пт, 18.12' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Сб, 19.12' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Вс, 20.12' })).toHaveAttribute('aria-pressed', 'false');

    const groups = screen.getAllByRole('group', { name: /^Щит \d+, секция [AB]$/ });
    expect(groups).toHaveLength(26);
    const shieldNumbers = new Set(groups.map((group) => group.getAttribute('data-shield')));
    expect(shieldNumbers.size).toBe(13);

    const shield1A = sectionGroup(1, 'A');
    const times1A = chipTimes(shield1A);
    expect(times1A).toHaveLength(24);
    expect(times1A[0]).toBe('09:00');
    expect(times1A[times1A.length - 1]).toBe('20:30');
    expect(times1A).toEqual([...times1A].sort());
    expect(within(shield1A).queryByText(TEXT.noTime)).not.toBeInTheDocument();

    const times13A = chipTimes(sectionGroup(13, 'A'));
    expect(times13A[0]).toBe('17:00');
    expect(times13A[times13A.length - 1]).toBe('20:30');
    expect(times13A).toHaveLength(8);

    expect(screen.queryByText(TEXT.error)).not.toBeInTheDocument();
    expect(screen.queryByText(TEXT.empty)).not.toBeInTheDocument();
  });

  it('показывает «нет данных» для отсутствующего ресурса и «нет времени» для секции без слотов (AC-9)', async () => {
    const client = makeClient({
      getResources: vi.fn(async () => makeRawResources({ excludedIds: [38] })),
      getWorkingTime: vi.fn(async () =>
        makeWorkingTime(WORK_DATES, { emptyResourceIds: [40] }),
      ),
    });
    renderApp(client);
    await waitReady();

    const groupNoData = sectionGroup(1, 'A');
    const groupNoTime = sectionGroup(1, 'B');
    const noDataNote = within(groupNoData).getByText(TEXT.noData);
    const noTimeNote = within(groupNoTime).getByText(TEXT.noTime);
    expect(noDataNote).toHaveAttribute('data-section-note', 'true');
    expect(noTimeNote).toHaveAttribute('data-section-note', 'true');
    // Подписи расположены под индексом секции (на месте строки чипов), а не справа от него.
    expect(groupNoData.querySelector('[data-section-head]')?.contains(noDataNote)).toBe(false);
    expect(groupNoTime.querySelector('[data-section-head]')?.contains(noTimeNote)).toBe(false);
    expect(noDataNote.previousElementSibling).toHaveAttribute('data-section-head', 'true');
    expect(noTimeNote.previousElementSibling).toHaveAttribute('data-section-head', 'true');
    expect(within(groupNoData).queryByRole('button')).not.toBeInTheDocument();
    expect(within(groupNoTime).queryByRole('button')).not.toBeInTheDocument();
    expect(chipTimes(sectionGroup(2, 'A'))).toHaveLength(24);
    expect(screen.getByAltText(TEXT.planAlt)).toBeInTheDocument();
  });

  it('показывает пустое состояние, если на дату нет ни одного свободного слота (AC-8)', async () => {
    const client = makeClient({
      getWorkingTime: vi.fn(async () => ({}) as Record<string, WorkInterval[]>),
    });
    renderApp(client);
    await waitReady();

    expect(screen.getByText(TEXT.empty)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: TEXT.openForm });
    expect(link).toHaveAttribute('href', CRM_FORM_URL);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.queryByRole('button', { name: /^\d{2}:\d{2}$/ })).not.toBeInTheDocument();
    expect(screen.getAllByText(TEXT.noTime)).toHaveLength(26);
    expect(screen.queryByText(TEXT.error)).not.toBeInTheDocument();
  });
});

describe('App: клик по слоту', () => {
  it('копирует подпись, показывает тост на 5 с и открывает CRM-форму; повторный клик в течение 1 с игнорируется (AC-6, edge 16)', async () => {
    const client = makeClient();
    const openSpy = stubOpen();
    const writeText = vi.fn(async (_text: string): Promise<void> => undefined);
    stubClipboard(writeText);

    let now = FIXED_NOW_MS;
    renderApp(client, () => now);
    await waitReady();

    vi.useFakeTimers();
    const chip = within(sectionGroup(5, 'A')).getByRole('button', { name: '11:30' });
    fireEvent.click(chip);

    expect(writeText).toHaveBeenCalledWith('Щит 5A, 18.12.2026, 11:30');
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledWith(CRM_FORM_URL, '_blank', 'noopener,noreferrer');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Щит 5A, 18.12.2026, 11:30 — откроется форма записи',
    );

    // Повторный клик в пределах 1 с — новая вкладка не открывается.
    fireEvent.click(chip);
    expect(openSpy).toHaveBeenCalledTimes(1);
    now += 500;
    fireEvent.click(chip);
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledTimes(1);

    // Через 1 с после первого клика клик снова работает.
    now += 600;
    fireEvent.click(chip);
    expect(openSpy).toHaveBeenCalledTimes(2);
    expect(writeText).toHaveBeenCalledTimes(2);

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.queryByText(/откроется форма записи/)).not.toBeInTheDocument();
  });

  it('при отказе буфера обмена CRM-форма открывается, тост остаётся (AC-7)', async () => {
    const client = makeClient();
    const openSpy = stubOpen();
    const writeText = vi.fn(async () => {
      throw new Error('Permission denied');
    });
    stubClipboard(writeText);

    renderApp(client);
    await waitReady();

    fireEvent.click(within(sectionGroup(5, 'A')).getByRole('button', { name: '11:30' }));
    await act(async () => {
      await flushPromises();
    });

    expect(writeText).toHaveBeenCalledWith('Щит 5A, 18.12.2026, 11:30');
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledWith(CRM_FORM_URL, '_blank', 'noopener,noreferrer');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Щит 5A, 18.12.2026, 11:30 — откроется форма записи',
    );
  });

  it('при отсутствии Clipboard API всё равно открывает форму и показывает тост (AC-7)', async () => {
    const client = makeClient();
    const openSpy = stubOpen();
    renderApp(client);
    await waitReady();

    fireEvent.click(within(sectionGroup(1, 'B')).getByRole('button', { name: '09:00' }));

    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Щит 1B, 18.12.2026, 09:00 — откроется форма записи',
    );
  });
});

describe('App: ошибки и повтор', () => {
  it('показывает ERROR с текстом, «Повторить» и ссылкой; чипы неактивны; повтор перезагружает данные (AC-10, AC-14)', async () => {
    let attempts = 0;
    const getResources = vi.fn(async (): Promise<unknown[]> => {
      attempts += 1;
      if (attempts === 1) {
        throw new BitrixApiError('network', 'getResources', 'нет сети');
      }
      return makeRawResources();
    });
    const client = makeClient({ getResources });
    const openSpy = stubOpen();
    renderApp(client);

    await waitFor(() => {
      expect(screen.getByText(TEXT.error)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: TEXT.retry })).toBeInTheDocument();
    const link = screen.getByRole('link', { name: TEXT.openForm });
    expect(link).toHaveAttribute('href', CRM_FORM_URL);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.queryByRole('button', { name: 'Пт, 18.12' })).not.toBeInTheDocument();

    const skeletonChips = document.querySelectorAll('[data-skeleton-chip]');
    expect(skeletonChips.length).toBeGreaterThan(0);
    skeletonChips.forEach((chip) => {
      expect(chip).toBeDisabled();
    });
    expect(screen.queryByRole('button', { name: /^\d{2}:\d{2}$/ })).not.toBeInTheDocument();
    const firstSkeleton = skeletonChips[0];
    if (firstSkeleton) fireEvent.click(firstSkeleton);
    expect(openSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: TEXT.retry }));
    await waitReady();

    // Первая попытка оборвалась на getResources (до getWorkingTime/getOccupancy),
    // повтор выполняет первичную загрузку заново — getOccupancy вызывается один раз.
    expect(getResources).toHaveBeenCalledTimes(2);
    expect(client.getOccupancy).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(TEXT.error)).not.toBeInTheDocument();
    expect(chipTimes(sectionGroup(1, 'A'))).toHaveLength(24);
  });

  it('при смене даты показывает загрузку и обновляет чипы; ранее загруженные даты берутся из кэша (AC-5)', async () => {
    const gate = deferred<OccupancyInterval[]>();
    const getOccupancy = vi.fn(async (_ids: readonly number[], dateTs: number) => {
      if (dateTs === occupancyDateTs('2026-12-19')) return gate.promise;
      return [] as OccupancyInterval[];
    });
    const client = makeClient({ getOccupancy });
    renderApp(client);
    await waitReady();

    expect(getOccupancy).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Сб, 19.12' }));
    await waitFor(() => {
      expect(getOccupancy).toHaveBeenCalledTimes(2);
    });
    expect(getOccupancy).toHaveBeenLastCalledWith(
      RESOURCE_IDS,
      occupancyDateTs('2026-12-19'),
      expect.anything(),
    );

    const pill19 = screen.getByRole('button', { name: 'Сб, 19.12' });
    expect(pill19).toHaveAttribute('aria-pressed', 'true');
    expect(pill19).toHaveAttribute('aria-busy', 'true');
    expect(pill19.querySelector('[data-date-spinner]')).not.toBeNull();
    const loadingChips = document.querySelectorAll('[data-skeleton-chip]');
    expect(loadingChips.length).toBeGreaterThan(0);
    loadingChips.forEach((chip) => {
      expect(chip).toBeDisabled();
    });

    await act(async () => {
      gate.resolve([makeOccupancyInterval([54], '2026-12-19', 9, 0, 23, 0)]);
    });
    await waitFor(() => {
      expect(within(sectionGroup(5, 'A')).getByText(TEXT.noTime)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Сб, 19.12' })).not.toHaveAttribute('aria-busy');
    expect(screen.getByRole('button', { name: 'Сб, 19.12' }).querySelector('[data-date-spinner]')).toBeNull();
    expect(chipTimes(sectionGroup(5, 'B'))).toHaveLength(24);

    // Ранее загруженная дата — из кэша, без запроса getOccupancy.
    fireEvent.click(screen.getByRole('button', { name: 'Пт, 18.12' }));
    expect(getOccupancy).toHaveBeenCalledTimes(2);
    expect(chipTimes(sectionGroup(5, 'A'))).toHaveLength(24);

    fireEvent.click(screen.getByRole('button', { name: 'Сб, 19.12' }));
    expect(getOccupancy).toHaveBeenCalledTimes(2);
    expect(within(sectionGroup(5, 'A')).getByText(TEXT.noTime)).toBeInTheDocument();
  });

  it('ошибка загрузки выбранной даты: баннер, «Повторить» запрашивает занятость этой даты (AC-11)', async () => {
    let calls = 0;
    const getOccupancy = vi.fn(async (): Promise<OccupancyInterval[]> => {
      calls += 1;
      if (calls === 2) {
        throw new BitrixApiError('network', 'getOccupancy', 'сбой сети');
      }
      return [];
    });
    const client = makeClient({ getOccupancy });
    renderApp(client);
    await waitReady();

    fireEvent.click(screen.getByRole('button', { name: 'Сб, 19.12' }));
    await waitFor(() => {
      expect(screen.getByText(TEXT.error)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: TEXT.retry })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: TEXT.openForm })).toBeInTheDocument();
    expect(screen.getByAltText(TEXT.planAlt)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Пт, 18.12' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Сб, 19.12' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('group', { name: /^Щит \d+, секция [AB]$/ })).toHaveLength(26);
    document.querySelectorAll('[data-skeleton-chip]').forEach((chip) => {
      expect(chip).toBeDisabled();
    });
    expect(screen.queryByRole('button', { name: /^\d{2}:\d{2}$/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: TEXT.retry }));
    await waitFor(() => {
      expect(screen.queryByText(TEXT.error)).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(chipTimes(sectionGroup(5, 'A'))).toHaveLength(24);
    });
    expect(getOccupancy).toHaveBeenCalledTimes(3);
    expect(getOccupancy).toHaveBeenLastCalledWith(
      RESOURCE_IDS,
      occupancyDateTs('2026-12-19'),
      expect.anything(),
    );
    expect(screen.getByRole('button', { name: 'Сб, 19.12' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('App: фильтр по времени', () => {
  it('после выбора 11:30 оставляет слоты 11:00–12:00 на всех щитах и сбрасывается кнопкой', async () => {
    const client = makeClient();
    renderApp(client);
    await waitReady();

    expect(chipTimes(sectionGroup(1, 'A'))).toHaveLength(24);
    const input = screen.getByLabelText(TEXT.timeFilterLabel);
    fireEvent.change(input, { target: { value: '11:30' } });

    expect(chipTimes(sectionGroup(1, 'A'))).toEqual(['11:00', '11:30', '12:00']);
    expect(chipTimes(sectionGroup(5, 'A'))).toEqual(['11:00', '11:30', '12:00']);

    const group13A = sectionGroup(13, 'A');
    expect(within(group13A).getByText(TEXT.noTimeInRange)).toBeInTheDocument();
    expect(within(group13A).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText(TEXT.timeFilterHintActive)).toBeInTheDocument();

    // 12 щитов × 2 секции × 3 слота (щит 13 работает с 17:00 и в диапазон не попадает).
    expect(document.querySelectorAll('[data-time]')).toHaveLength(72);
    expect(client.getOccupancy).toHaveBeenCalledTimes(1);

    const resetButton = screen.getByRole('button', { name: TEXT.timeFilterReset });
    expect(resetButton).toBeEnabled();
    fireEvent.click(resetButton);
    expect(chipTimes(sectionGroup(1, 'A'))).toHaveLength(24);
    expect(chipTimes(sectionGroup(13, 'A'))).toHaveLength(8);
    expect(screen.getByLabelText(TEXT.timeFilterLabel)).toHaveValue('');
    expect(resetButton).toBeDisabled();
  });

  it('в списке только время 09:00–20:30 с шагом 30 минут: 17:31 выбрать нельзя, 17:30 фильтрует', async () => {
    renderApp(makeClient());
    await waitReady();

    const select = screen.getByLabelText(TEXT.timeFilterLabel);
    expect(select.tagName).toBe('SELECT');
    const optionValues = within(select)
      .getAllByRole('option')
      .map((option) => (option as HTMLOptionElement).value);
    expect(optionValues[0]).toBe('');
    expect(optionValues).toHaveLength(25);
    expect(optionValues[1]).toBe('09:00');
    expect(optionValues[optionValues.length - 1]).toBe('20:30');
    expect(optionValues).toContain('17:00');
    expect(optionValues).toContain('17:30');
    expect(optionValues).not.toContain('17:31');
    expect(optionValues).not.toContain('08:30');
    expect(optionValues).not.toContain('21:00');
    expect(optionValues.filter((value) => value !== '')).toHaveLength(24);
    for (const value of optionValues) {
      if (value === '') continue;
      const [hours, minutes] = value.split(':').map(Number);
      const totalMinutes = hours * 60 + minutes;
      expect(minutes % 30).toBe(0);
      expect(totalMinutes).toBeGreaterThanOrEqual(9 * 60);
      expect(totalMinutes).toBeLessThanOrEqual(20 * 60 + 30);
    }

    fireEvent.change(select, { target: { value: '17:31' } });
    expect(select).toHaveValue('');
    expect(chipTimes(sectionGroup(1, 'A'))).toHaveLength(24);
    expect(screen.getByRole('button', { name: TEXT.timeFilterReset })).toBeDisabled();

    fireEvent.change(select, { target: { value: '17:30' } });
    expect(select).toHaveValue('17:30');
    expect(chipTimes(sectionGroup(1, 'A'))).toEqual(['17:00', '17:30', '18:00']);
    expect(chipTimes(sectionGroup(13, 'A'))).toEqual(['17:00', '17:30', '18:00']);
  });

  it('сохраняет фильтр при переключении даты и применяет его к слотам новой даты', async () => {
    const gate = deferred<OccupancyInterval[]>();
    const getOccupancy = vi.fn(async (_ids: readonly number[], dateTs: number) => {
      if (dateTs === occupancyDateTs('2026-12-19')) return gate.promise;
      return [] as OccupancyInterval[];
    });
    renderApp(makeClient({ getOccupancy }));
    await waitReady();

    fireEvent.change(screen.getByLabelText(TEXT.timeFilterLabel), {
      target: { value: '11:30' },
    });
    expect(chipTimes(sectionGroup(1, 'A'))).toEqual(['11:00', '11:30', '12:00']);

    fireEvent.click(screen.getByRole('button', { name: 'Сб, 19.12' }));
    await waitFor(() => {
      expect(getOccupancy).toHaveBeenCalledTimes(2);
    });
    expect(document.querySelectorAll('[data-skeleton-chip]').length).toBeGreaterThan(0);
    expect(screen.queryByText(TEXT.filterEmpty)).not.toBeInTheDocument();
    expect(screen.getByLabelText(TEXT.timeFilterLabel)).toHaveValue('11:30');

    await act(async () => {
      gate.resolve([]);
    });
    await waitFor(() => {
      expect(chipTimes(sectionGroup(1, 'A'))).toEqual(['11:00', '11:30', '12:00']);
    });
    expect(screen.getByLabelText(TEXT.timeFilterLabel)).toHaveValue('11:30');
    expect(screen.getByText(TEXT.timeFilterHintActive)).toBeInTheDocument();
  });

  it('при полностью пустой дате с активным фильтром показывает только общее пустое состояние', async () => {
    renderApp(
      makeClient({
        getWorkingTime: vi.fn(async () => ({}) as Record<string, WorkInterval[]>),
      }),
    );
    await waitReady();

    fireEvent.change(screen.getByLabelText(TEXT.timeFilterLabel), {
      target: { value: '11:30' },
    });

    expect(screen.getByText(TEXT.empty)).toBeInTheDocument();
    expect(screen.queryByText(TEXT.filterEmpty)).not.toBeInTheDocument();
    expect(screen.getAllByText(TEXT.noTime)).toHaveLength(26);
  });

  it('если в выбранное время слотов нет, показывает предупреждение и «нет в это время» в секциях', async () => {
    // Занятость 09:00–20:30 оставляет всем щитам только слот 20:30.
    const client = makeClient({
      getOccupancy: vi.fn(async () => [
        makeOccupancyInterval([...RESOURCE_IDS], DEFAULT_DATE, 9, 0, 20, 30),
      ]),
    });
    renderApp(client);
    await waitReady();
    expect(chipTimes(sectionGroup(1, 'A'))).toEqual(['20:30']);

    fireEvent.change(screen.getByLabelText(TEXT.timeFilterLabel), {
      target: { value: '09:00' },
    });

    expect(screen.getByText(TEXT.filterEmpty)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^\d{2}:\d{2}$/ })).not.toBeInTheDocument();
    expect(screen.getAllByText(TEXT.noTimeInRange)).toHaveLength(26);
    expect(screen.queryByText(TEXT.empty)).not.toBeInTheDocument();
  });
});

describe('App: отказ изображения и узкий экран', () => {
  it('при ошибке загрузки схемы показывает сообщение и карточки щитов 1–13 с чипами (AC-12)', async () => {
    const client = makeClient();
    const openSpy = stubOpen();
    const writeText = vi.fn(async (_text: string): Promise<void> => undefined);
    stubClipboard(writeText);
    renderApp(client);
    await waitReady();

    fireEvent.error(screen.getByAltText(TEXT.planAlt));

    expect(screen.getByText(TEXT.planUnavailable)).toBeInTheDocument();
    expect(screen.queryByAltText(TEXT.planAlt)).not.toBeInTheDocument();
    const cards = screen.getAllByRole('article');
    expect(cards).toHaveLength(13);
    expect(cards.map((card) => card.getAttribute('data-shield-card'))).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
      '11',
      '12',
      '13',
    ]);
    expect(screen.getAllByRole('group', { name: /^Щит \d+, секция [AB]$/ })).toHaveLength(26);
    expect(chipTimes(sectionGroup(1, 'A'))).toHaveLength(24);

    fireEvent.click(within(sectionGroup(5, 'A')).getByRole('button', { name: '11:30' }));
    expect(openSpy).toHaveBeenCalledWith(CRM_FORM_URL, '_blank', 'noopener,noreferrer');
    expect(writeText).toHaveBeenCalledWith('Щит 5A, 18.12.2026, 11:30');
    expect(
      screen.getByText('Щит 5A, 18.12.2026, 11:30 — откроется форма записи'),
    ).toBeInTheDocument();
  });

  it('колесо мыши над строкой доступного времени прокручивает чипы вправо/влево; вне области работает обычная прокрутка', async () => {
    const client = makeClient();
    renderApp(client);
    await waitReady();

    const row = sectionGroup(1, 'A').querySelector('[data-slots-row]') as HTMLElement | null;
    expect(row).not.toBeNull();
    if (!row) return;

    let scrollLeft = 0;
    Object.defineProperty(row, 'clientWidth', { value: 200, configurable: true });
    Object.defineProperty(row, 'scrollWidth', { value: 600, configurable: true });
    Object.defineProperty(row, 'scrollLeft', {
      get: () => scrollLeft,
      set: (value: number) => {
        scrollLeft = value;
      },
      configurable: true,
    });

    const down = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true });
    row.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(scrollLeft).toBe(120);

    const up = new WheelEvent('wheel', { deltaY: -70, bubbles: true, cancelable: true });
    row.dispatchEvent(up);
    expect(up.defaultPrevented).toBe(true);
    expect(scrollLeft).toBe(50);

    // Вне области доступного времени обработчик не установлен — вертикальная прокрутка страницы свободна.
    const outside = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true });
    document.body.dispatchEvent(outside);
    expect(outside.defaultPrevented).toBe(false);
    expect(scrollLeft).toBe(50);

    // Если строка не переполнена по ширине (например, карточки с переносом чипов),
    // вертикальное колесо не перехватывается.
    Object.defineProperty(row, 'scrollWidth', { value: 200, configurable: true });
    const notScrollable = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true });
    row.dispatchEvent(notScrollable);
    expect(notScrollable.defaultPrevented).toBe(false);
    expect(scrollLeft).toBe(50);
  });

  it('щит с некорректной записью секции в layout показывается только в резервном списке, без дубля на схеме (edge 23)', async () => {
    const brokenLayout = {
      image: DEFAULT_ROOM_LAYOUT.image,
      shields: DEFAULT_ROOM_LAYOUT.shields,
      sections: DEFAULT_ROOM_LAYOUT.sections.map((section) =>
        section.shieldNumber === 2 && section.index === 'B'
          ? { ...section, resourceId: 38 } // дубль resourceId — запись некорректна
          : section,
      ),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => brokenLayout,
      })) as unknown as typeof fetch,
    );
    const client = makeClient();
    renderApp(client);
    await waitReady();

    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(1);
    });
    expect(screen.getByRole('article')).toHaveAttribute('data-shield-card', '2');
    expect(document.querySelector('[data-shield-block="2"]')).toBeNull();
    expect(document.querySelectorAll('[data-shield-block]')).toHaveLength(12);
    // У щита 2 ровно одна группа каждой секции — из карточки, без дубля на схеме.
    expect(screen.getAllByRole('group', { name: 'Щит 2, секция A' })).toHaveLength(1);
    expect(screen.getAllByRole('group', { name: 'Щит 2, секция B' })).toHaveLength(1);
    expect(within(screen.getByRole('group', { name: 'Щит 2, секция A' })).getByRole('button', { name: '09:00' })).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Щит 2, секция B' })).getByText(TEXT.noData)).toBeInTheDocument();
    expect(screen.getAllByRole('group', { name: /^Щит \d+, секция [AB]$/ })).toHaveLength(26);
  });

  it('на узком экране (< 900 px) показывает схему без наложенных блоков и список карточек (AC-13)', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
    const client = makeClient();
    renderApp(client);
    await waitReady();

    expect(screen.getByAltText(TEXT.planAlt)).toBeInTheDocument();
    expect(screen.queryByText(TEXT.planUnavailable)).not.toBeInTheDocument();
    expect(document.querySelectorAll('[data-shield-block]')).toHaveLength(0);
    expect(screen.getAllByRole('article')).toHaveLength(13);
    expect(screen.getAllByRole('group', { name: /^Щит \d+, секция [AB]$/ })).toHaveLength(26);
    expect(chipTimes(sectionGroup(1, 'A'))).toHaveLength(24);
    expect(screen.getByRole('button', { name: 'Пт, 18.12' })).toBeInTheDocument();
  });
});
