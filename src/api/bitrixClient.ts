import {
  BITRIX_ACTION_PREFIX,
  BITRIX_BASE_URL,
  CLUB_TIMEZONE,
  CRM_FORM_ID,
  CRM_FORM_SEC,
  MAX_IDS_BATCH,
  REQUEST_TIMEOUT_MS,
} from '../config';
import { isValidDateString } from '../domain/time';
import type { OccupancyInterval, WorkInterval } from '../domain/types';
import { BitrixApiError } from './errors';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface BitrixClientConfig {
  readonly baseUrl?: string;
  readonly actionPrefix?: string;
  readonly formId?: string;
  readonly sec?: string;
  readonly timezone?: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: FetchLike;
}

export interface AutoSelectionData {
  readonly resourceId?: number;
  readonly date: string;
}

export interface BitrixClient {
  getResources(ids: readonly number[], signal?: AbortSignal): Promise<unknown[]>;
  getAutoSelectionData(
    resourceIds: readonly number[],
    signal?: AbortSignal,
  ): Promise<AutoSelectionData>;
  getWorkingTime(
    ids: readonly number[],
    dateFromTs: number,
    dateToTs: number,
    signal?: AbortSignal,
  ): Promise<Record<string, WorkInterval[]>>;
  getOccupancy(
    ids: readonly number[],
    dateTs: number,
    signal?: AbortSignal,
  ): Promise<OccupancyInterval[]>;
}

type BitrixMethod = 'getResources' | 'getAutoSelectionData' | 'getWorkingTime' | 'getOccupancy';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

function appendList(body: URLSearchParams, name: string, values: readonly number[]): void {
  for (const value of values) {
    body.append(name, String(value));
  }
}

function parseWorkingTimeData(method: string, data: unknown): Record<string, WorkInterval[]> {
  if (!isRecord(data)) {
    throw new BitrixApiError('invalid', method, 'data не является объектом');
  }
  const result: Record<string, WorkInterval[]> = {};
  for (const [key, value] of Object.entries(data)) {
    if (!Array.isArray(value)) {
      throw new BitrixApiError('invalid', method, `интервалы ресурса ${key} не являются массивом`);
    }
    const intervals: WorkInterval[] = [];
    for (const item of value) {
      if (
        !isRecord(item) ||
        !isFiniteNumber(item.fromTs) ||
        !isFiniteNumber(item.toTs)
      ) {
        throw new BitrixApiError('invalid', method, `некорректный рабочий интервал ресурса ${key}`);
      }
      intervals.push({ fromTs: item.fromTs, toTs: item.toTs });
    }
    result[key] = intervals;
  }
  return result;
}

function parseOccupancyData(method: string, data: unknown): OccupancyInterval[] {
  if (!Array.isArray(data)) {
    throw new BitrixApiError('invalid', method, 'data не является массивом');
  }
  const result: OccupancyInterval[] = [];
  for (const [index, item] of data.entries()) {
    if (!isRecord(item)) {
      throw new BitrixApiError('invalid', method, `некорректная запись занятости #${index}`);
    }
    const rawIds: unknown = item.resourcesIds;
    if (!Array.isArray(rawIds)) {
      throw new BitrixApiError('invalid', method, `некорректный список ресурсов занятости #${index}`);
    }
    const ids: unknown[] = rawIds;
    if (!ids.every((value) => isFiniteNumber(value))) {
      throw new BitrixApiError('invalid', method, `некорректный список ресурсов занятости #${index}`);
    }
    if (!isFiniteNumber(item.fromTs) || !isFiniteNumber(item.toTs)) {
      throw new BitrixApiError('invalid', method, `некорректные границы занятости #${index}`);
    }
    result.push({
      resourcesIds: ids as number[],
      fromTs: item.fromTs,
      toTs: item.toTs,
    });
  }
  return result;
}

export function createBitrixClient(config: BitrixClientConfig = {}): BitrixClient {
  const baseUrl = config.baseUrl ?? BITRIX_BASE_URL;
  const actionPrefix = config.actionPrefix ?? BITRIX_ACTION_PREFIX;
  const formId = config.formId ?? CRM_FORM_ID;
  const sec = config.sec ?? CRM_FORM_SEC;
  const timezone = config.timezone ?? CLUB_TIMEZONE;
  const timeoutMs = config.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const fetchImpl: FetchLike =
    config.fetchImpl ?? ((input, init) => fetch(input, init));

  function buildBody(extra: (body: URLSearchParams) => void): URLSearchParams {
    const body = new URLSearchParams();
    body.set('formId', formId);
    body.set('sec', sec);
    extra(body);
    return body;
  }

  async function request(
    method: BitrixMethod,
    body: URLSearchParams,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const url = `${baseUrl}?action=${actionPrefix}${method}`;
    const controller = new AbortController();
    let timedOut = false;

    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const onExternalAbort = (): void => {
      controller.abort();
    };

    if (signal) {
      if (signal.aborted) {
        controller.abort();
      } else {
        signal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    try {
      // Простой CORS-запрос: POST + URLSearchParams, без пользовательских заголовков (preflight не нужен).
      const response = await fetchImpl(url, {
        method: 'POST',
        body,
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new BitrixApiError('http', method, `HTTP ${response.status}`);
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch (parseError) {
        if (timedOut || signal?.aborted || controller.signal.aborted) {
          throw parseError;
        }
        throw new BitrixApiError('invalid', method, 'ответ не является валидным JSON');
      }

      if (!isRecord(payload) || (payload.status !== 'success' && payload.status !== 'error')) {
        throw new BitrixApiError('invalid', method, 'неожиданная структура ответа');
      }

      if (payload.status === 'error') {
        const errors: unknown[] = Array.isArray(payload.errors) ? payload.errors : [];
        const first = errors.find((item): item is Record<string, unknown> => isRecord(item));
        const message =
          first && typeof first.message === 'string' && first.message.length > 0
            ? first.message
            : 'Битрикс24 вернул ошибку';
        const code = first && isFiniteNumber(first.code) ? first.code : undefined;
        throw new BitrixApiError('api', method, message, code);
      }

      if (!('data' in payload)) {
        throw new BitrixApiError('invalid', method, 'в ответе отсутствует поле data');
      }

      return payload.data;
    } catch (error) {
      if (error instanceof BitrixApiError) throw error;
      if (timedOut) {
        throw new BitrixApiError('timeout', method, `превышен таймаут ${timeoutMs} мс`);
      }
      if (signal?.aborted || controller.signal.aborted) {
        throw new BitrixApiError('aborted', method, 'запрос отменён');
      }
      const detail = error instanceof Error ? error.message : 'неизвестная ошибка';
      throw new BitrixApiError('network', method, `сетевая ошибка: ${detail}`);
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  return {
    async getResources(ids, signal) {
      const data = await request(
        'getResources',
        buildBody((body) => appendList(body, 'ids[]', ids)),
        signal,
      );
      if (!Array.isArray(data)) {
        throw new BitrixApiError('invalid', 'getResources', 'data не является массивом');
      }
      return data;
    },

    async getAutoSelectionData(resourceIds, signal) {
      const data = await request(
        'getAutoSelectionData',
        buildBody((body) => {
          body.set('timezone', timezone);
          appendList(body, 'resourceIds[]', resourceIds);
        }),
        signal,
      );
      if (!isRecord(data) || typeof data.date !== 'string' || !isValidDateString(data.date)) {
        throw new BitrixApiError('invalid', 'getAutoSelectionData', 'некорректная дата по умолчанию');
      }
      return {
        date: data.date,
        ...(isFiniteNumber(data.resourceId) ? { resourceId: data.resourceId } : {}),
      };
    },

    async getWorkingTime(ids, dateFromTs, dateToTs, signal) {
      if (ids.length === 0) return {};
      const batches = chunk(ids, MAX_IDS_BATCH);
      const parts = await Promise.all(
        batches.map(async (batch) => {
          const data = await request(
            'getWorkingTime',
            buildBody((body) => {
              appendList(body, 'ids[]', batch);
              body.set('dateFromTs', String(dateFromTs));
              body.set('dateToTs', String(dateToTs));
            }),
            signal,
          );
          return parseWorkingTimeData('getWorkingTime', data);
        }),
      );
      const merged: Record<string, WorkInterval[]> = {};
      for (const part of parts) {
        for (const [key, intervals] of Object.entries(part)) {
          const existing = merged[key];
          merged[key] = existing ? [...existing, ...intervals] : intervals;
        }
      }
      return merged;
    },

    async getOccupancy(ids, dateTs, signal) {
      if (ids.length === 0) return [];
      const batches = chunk(ids, MAX_IDS_BATCH);
      const parts = await Promise.all(
        batches.map(async (batch) => {
          const data = await request(
            'getOccupancy',
            buildBody((body) => {
              appendList(body, 'ids[]', batch);
              body.set('dateTs', String(dateTs));
            }),
            signal,
          );
          return parseOccupancyData('getOccupancy', data);
        }),
      );
      return parts.flat();
    },
  };
}

/** Клиент по умолчанию: публичные методы CRM-формы Битрикс24. */
export const defaultBitrixClient: BitrixClient = createBitrixClient();
