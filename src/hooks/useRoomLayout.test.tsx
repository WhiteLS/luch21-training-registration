import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_ROOM_LAYOUT } from '../domain/layout';
import { useRoomLayout } from './useRoomLayout';

function stubFetch(impl: (url: string, init?: RequestInit) => Promise<Response>) {
  const spy = vi.fn(impl);
  vi.stubGlobal('fetch', spy);
  return spy;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useRoomLayout', () => {
  it('загружает и разбирает public/data/room-layout.json, заменяя резервную раскладку', async () => {
    const customLayout = { ...DEFAULT_ROOM_LAYOUT, image: 'img/custom-plan.jpg' };
    const fetchSpy = stubFetch(
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => customLayout,
        }) as unknown as Response,
    );
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const { result } = renderHook(() => useRoomLayout());

    // До ответа используется резервная копия раскладки.
    expect(result.current.image).toBe('img/room-plan.svg');
    expect(result.current.shields).toHaveLength(13);

    await waitFor(() => {
      expect(result.current.image).toBe('img/custom-plan.jpg');
    });
    expect(result.current.shields).toHaveLength(13);
    expect(result.current.sections).toHaveLength(26);
    expect(result.current.supplementalShieldNumbers).toEqual([]);
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringMatching(/data\/room-layout\.json$/),
      expect.objectContaining({ signal: expect.anything() }),
    );
  });

  it('при сетевой ошибке остаётся на резервной раскладке и пишет ошибку в консоль', async () => {
    stubFetch(() => Promise.reject(new Error('offline')));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const { result } = renderHook(() => useRoomLayout());

    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalled();
    });
    expect(result.current.image).toBe('img/room-plan.svg');
    expect(result.current.shields).toHaveLength(13);
    expect(result.current.sections).toHaveLength(26);
  });

  it('при HTTP-ошибке и невалидном JSON остаётся на резервной раскладке', async () => {
    stubFetch(
      async () =>
        ({
          ok: false,
          status: 500,
          json: async () => ({}),
        }) as unknown as Response,
    );
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const first = renderHook(() => useRoomLayout());
    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalled();
    });
    expect(first.result.current.shields).toHaveLength(13);

    errorSpy.mockClear();
    stubFetch(
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => {
            throw new SyntaxError('Unexpected token');
          },
        }) as unknown as Response,
    );
    const second = renderHook(() => useRoomLayout());
    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalled();
    });
    expect(second.result.current.image).toBe('img/room-plan.svg');
    expect(second.result.current.shields).toHaveLength(13);
  });

  it('применяет валидные записи и игнорирует некорректные записи layout (edge 23)', async () => {
    const brokenLayout = {
      image: 'img/room-plan.svg',
      shields: [
        { shieldNumber: 1, xPct: 50, yPct: 50, chipSide: 'LEFT' },
        { shieldNumber: 2, xPct: 150, yPct: 50, chipSide: 'LEFT' },
      ],
      sections: [{ shieldNumber: 1, index: 'A', resourceId: 38 }],
    };
    stubFetch(
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => brokenLayout,
        }) as unknown as Response,
    );
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const { result } = renderHook(() => useRoomLayout());

    await waitFor(() => {
      expect(result.current.shields).toHaveLength(1);
    });
    expect(result.current.shields[0]?.shieldNumber).toBe(1);
    expect(result.current.sections).toHaveLength(1);
    expect(result.current.supplementalShieldNumbers).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13,
    ]);
    expect(errorSpy).toHaveBeenCalled();
  });
});
