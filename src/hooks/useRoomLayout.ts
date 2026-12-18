import { useEffect, useState } from 'react';
import { LAYOUT_PATH } from '../config';
import { DEFAULT_ROOM_LAYOUT, parseRoomLayout } from '../domain/layout';
import type { ParsedRoomLayout } from '../domain/types';
import { resolveAssetUrl } from '../utils/url';

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

/**
 * Загружает public/data/room-layout.json. До ответа и при недоступности файла используется
 * резервная копия раскладки DEFAULT_ROOM_LAYOUT.
 */
export function useRoomLayout(): ParsedRoomLayout {
  const [layout, setLayout] = useState<ParsedRoomLayout>(() =>
    parseRoomLayout(DEFAULT_ROOM_LAYOUT),
  );

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const load = async (): Promise<void> => {
      try {
        const response = await fetch(resolveAssetUrl(LAYOUT_PATH), { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const raw: unknown = await response.json();
        if (!active) return;
        setLayout(parseRoomLayout(raw));
      } catch (error) {
        if (!active || isAbortError(error)) return;
        console.error(
          '[LUCH21] не удалось загрузить room-layout.json:',
          error instanceof Error ? error.message : 'неизвестная ошибка',
        );
      }
    };

    void load();

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  return layout;
}
