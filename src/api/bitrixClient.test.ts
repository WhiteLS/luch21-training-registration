import { describe, expect, it, vi } from 'vitest';
import { BITRIX_ACTION_PREFIX, BITRIX_BASE_URL, CLUB_TIMEZONE, CRM_FORM_ID, CRM_FORM_SEC } from '../config';
import { createBitrixClient, type FetchLike } from './bitrixClient';
import { BitrixApiError } from './errors';

interface FakeResponseInit {
  readonly ok?: boolean;
  readonly status?: number;
}

function jsonResponse(payload: unknown, init: FakeResponseInit = {}): Response {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => payload,
  } as unknown as Response;
}

function success(data: unknown): Response {
  return jsonResponse({ status: 'success', data, errors: [] });
}

function makeFetch(handler: (url: string, init?: RequestInit) => Promise<Response> | Response) {
  return vi.fn((url: string, init?: RequestInit) => Promise.resolve(handler(url, init)));
}

function makeClient(fetchImpl: FetchLike, timeoutMs = 10_000) {
  return createBitrixClient({ fetchImpl, timeoutMs });
}

describe('Bitrix client: request format (spec §6)', () => {
  it('sends a simple CORS POST with URLSearchParams and no custom headers for getResources', async () => {
    const fetchImpl = makeFetch(() => success([{ id: 38 }]));
    const client = makeClient(fetchImpl);

    await expect(client.getResources([38, 40])).resolves.toEqual([{ id: 38 }]);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BITRIX_BASE_URL}?action=${BITRIX_ACTION_PREFIX}getResources`);
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(URLSearchParams);
    expect(init).not.toHaveProperty('headers');
    const body = init.body as URLSearchParams;
    expect(body.get('formId')).toBe(CRM_FORM_ID);
    expect(body.get('sec')).toBe(CRM_FORM_SEC);
    expect(body.getAll('ids[]')).toEqual(['38', '40']);
  });

  it('getAutoSelectionData sends timezone and resourceIds[] and validates the date', async () => {
    const fetchImpl = makeFetch(() =>
      success({ resourceId: 58, date: '2026-12-18' }),
    );
    const client = makeClient(fetchImpl);

    const result = await client.getAutoSelectionData([38, 40]);
    expect(result).toEqual({ resourceId: 58, date: '2026-12-18' });

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('PublicForm.getAutoSelectionData');
    const body = init.body as URLSearchParams;
    expect(body.get('timezone')).toBe(CLUB_TIMEZONE);
    expect(body.getAll('resourceIds[]')).toEqual(['38', '40']);
  });

  it('rejects getAutoSelectionData with an invalid date shape', async () => {
    const client = makeClient(makeFetch(() => success({ date: '18.12.2026' })));
    await expect(client.getAutoSelectionData([38])).rejects.toMatchObject({
      kind: 'invalid',
      method: 'getAutoSelectionData',
    });
  });

  it('getWorkingTime sends ids[], dateFromTs, dateToTs and validates intervals', async () => {
    const fetchImpl = makeFetch(() =>
      success({ '38': [{ fromTs: 100, toTs: 200 }] }),
    );
    const client = makeClient(fetchImpl);

    const result = await client.getWorkingTime([38], 1000, 2000);
    expect(result).toEqual({ '38': [{ fromTs: 100, toTs: 200 }] });

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('PublicForm.getWorkingTime');
    const body = init.body as URLSearchParams;
    expect(body.getAll('ids[]')).toEqual(['38']);
    expect(body.get('dateFromTs')).toBe('1000');
    expect(body.get('dateToTs')).toBe('2000');

    const badClient = makeClient(makeFetch(() => success({ '38': [{ fromTs: 'x', toTs: 2 }] })));
    await expect(badClient.getWorkingTime([38], 1, 2)).rejects.toMatchObject({ kind: 'invalid' });
  });

  it('getOccupancy sends ids[] and dateTs and validates the array shape', async () => {
    const data = [{ resourcesIds: [38, 40], fromTs: 100, toTs: 200 }];
    const fetchImpl = makeFetch(() => success(data));
    const client = makeClient(fetchImpl);

    await expect(client.getOccupancy([38, 40], 12345)).resolves.toEqual(data);

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('PublicForm.getOccupancy');
    const body = init.body as URLSearchParams;
    expect(body.getAll('ids[]')).toEqual(['38', '40']);
    expect(body.get('dateTs')).toBe('12345');

    const badClient = makeClient(makeFetch(() => success([{ resourcesIds: '38', fromTs: 1, toTs: 2 }])));
    await expect(badClient.getOccupancy([38], 1)).rejects.toMatchObject({ kind: 'invalid' });
  });

  it('getResources rejects non-array data', async () => {
    const client = makeClient(makeFetch(() => success({ items: [] })));
    await expect(client.getResources([38])).rejects.toMatchObject({ kind: 'invalid' });
  });
});

describe('Bitrix client: errors', () => {
  it('maps status:error with HTTP 200 to api error with code and message', async () => {
    const fetchImpl = makeFetch(() =>
      jsonResponse({
        status: 'error',
        data: null,
        errors: [{ message: 'Permission denied', code: 403, customData: { isPublic: false } }],
      }),
    );
    const client = makeClient(fetchImpl);
    const error = await client.getResources([38]).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(BitrixApiError);
    expect(error).toMatchObject({ kind: 'api', code: 403, message: 'Permission denied' });
  });

  it('maps invalid JSON to invalid error', async () => {
    const fetchImpl = makeFetch(
      () =>
        ({
          ok: true,
          status: 200,
          json: async () => {
            throw new SyntaxError('Unexpected token');
          },
        }) as unknown as Response,
    );
    const client = makeClient(fetchImpl);
    await expect(client.getResources([38])).rejects.toMatchObject({ kind: 'invalid' });
  });

  it('maps HTTP error status to http error', async () => {
    const client = makeClient(makeFetch(() => jsonResponse({}, { ok: false, status: 500 })));
    await expect(client.getResources([38])).rejects.toMatchObject({ kind: 'http' });
  });

  it('maps network rejection to network error', async () => {
    const client = makeClient(
      makeFetch(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    await expect(client.getResources([38])).rejects.toMatchObject({ kind: 'network' });
  });

  it('maps unexpected envelope to invalid error', async () => {
    const client = makeClient(makeFetch(() => jsonResponse({ status: 'weird', data: [] })));
    await expect(client.getResources([38])).rejects.toMatchObject({ kind: 'invalid' });
  });

  it('aborts on external signal and reports aborted', async () => {
    const fetchImpl = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );
    const client = makeClient(fetchImpl);
    const controller = new AbortController();
    const promise = client.getResources([38], controller.signal);
    controller.abort();
    await expect(promise).rejects.toMatchObject({ kind: 'aborted' });
  });

  it('times out after timeoutMs and reports timeout', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );
    const client = makeClient(fetchImpl, 10_000);
    const promise = client.getResources([38]);
    // Обработчик rejection присоединяется до прокрутки таймеров, чтобы избежать unhandled rejection.
    const rejection = expect(promise).rejects.toMatchObject({ kind: 'timeout' });
    await vi.advanceTimersByTimeAsync(10_000);
    await rejection;
  });
});
