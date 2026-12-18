import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_ROOM_LAYOUT, parseRoomLayout } from './layout';
import { getPrimaryResource, getResourceTimeZone, parseResources } from './resources';
import { InvalidResponseError } from './errors';
import { makeRawResources } from '../test/fixtures';
import { formatSlotDuration } from '../utils/format';

describe('parseResources', () => {
  it('parses 26 valid resources, ignores malformed/unknown/duplicate entries and logs errors', () => {
    const logger = { error: vi.fn() };
    const raw = [
      ...makeRawResources(),
      { id: 999, slotSize: 150, slotRanges: [] },
      { id: 38, slotSize: 150, slotRanges: [{ from: 540, to: 1380, timezone: 'Europe/Moscow' }] },
      { id: 42, slotSize: 0, slotRanges: [{ from: 540, to: 1380, timezone: 'Europe/Moscow' }] },
      { id: 44, slotSize: 150, slotRanges: [{ from: 540, to: 1380, timezone: 'Bad/Zone' }] },
      null,
    ];
    const result = parseResources(raw, logger);
    expect(result.size).toBe(26);
    expect(result.get(38)?.slotSize).toBe(150);
    expect(result.get(164)?.slotRanges[0]?.from).toBe(1020);
    expect(logger.error).toHaveBeenCalled();
  });

  it('returns an empty map for an empty response (AC-15)', () => {
    expect(parseResources([], { error: vi.fn() }).size).toBe(0);
  });

  it('throws InvalidResponseError when data is not an array', () => {
    expect(() => parseResources({}, { error: vi.fn() })).toThrow(InvalidResponseError);
  });

  it('picks the primary resource and timezone by RESOURCE_IDS order', () => {
    const resources = parseResources(makeRawResources({ excludedIds: [38, 40] }));
    const primary = getPrimaryResource(resources);
    expect(primary?.id).toBe(42);
    expect(primary ? getResourceTimeZone(primary) : null).toBe('Europe/Moscow');
    expect(getPrimaryResource(new Map())).toBeNull();
  });
});

describe('parseRoomLayout', () => {
  it('accepts the default layout: 13 markers, 26 sections, nothing supplemental', () => {
    const logger = { error: vi.fn() };
    const layout = parseRoomLayout(DEFAULT_ROOM_LAYOUT, logger);
    expect(logger.error).not.toHaveBeenCalled();
    expect(layout.image).toBe('img/room-plan.svg');
    expect(layout.shields).toHaveLength(13);
    expect(layout.sections).toHaveLength(26);
    expect(layout.supplementalShieldNumbers).toEqual([]);
    expect(layout.sections.find((s) => s.shieldNumber === 5 && s.index === 'A')?.resourceId).toBe(54);
    expect(layout.sections.find((s) => s.shieldNumber === 13 && s.index === 'B')?.resourceId).toBe(168);
  });

  it('ignores invalid records (edge 23) and reports affected shields as supplemental', () => {
    const logger = { error: vi.fn() };
    const layout = parseRoomLayout(
      {
        image: '',
        shields: [
          { shieldNumber: 1, xPct: 50, yPct: 50, chipSide: 'LEFT' },
          { shieldNumber: 1, xPct: 60, yPct: 60, chipSide: 'LEFT' },
          { shieldNumber: 2, xPct: 120, yPct: 50, chipSide: 'LEFT' },
          { shieldNumber: 3, xPct: 50, yPct: 50, chipSide: 'DIAGONAL' },
          { shieldNumber: 4, xPct: 50, yPct: 50, chipSide: 'TOP' },
          'oops',
        ],
        sections: [
          { shieldNumber: 1, index: 'A', resourceId: 38 },
          { shieldNumber: 1, index: 'B', resourceId: 40 },
          { shieldNumber: 2, index: 'A', resourceId: 42 },
          { shieldNumber: 2, index: 'B', resourceId: 38 },
          { shieldNumber: 3, index: 'C', resourceId: 44 },
          { shieldNumber: 4, index: 'A', resourceId: 50 },
        ],
      },
      logger,
    );

    expect(layout.image).toBe('img/room-plan.svg');
    expect(layout.shields.map((s) => s.shieldNumber)).toEqual([1, 4]);
    expect(layout.sections.map((s) => `${s.shieldNumber}${s.index}:${s.resourceId}`)).toEqual([
      '1A:38',
      '1B:40',
      '2A:42',
      '4A:50',
    ]);
    // 2 — битые координаты и дубль resourceId; 4 — нет секции B; 3 и 5–13 — нет меток.
    expect(layout.supplementalShieldNumbers).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(logger.error).toHaveBeenCalled();
  });

  it('handles non-object input without throwing', () => {
    const logger = { error: vi.fn() };
    const layout = parseRoomLayout(null, logger);
    expect(layout.shields).toEqual([]);
    expect(layout.sections).toEqual([]);
    expect(layout.supplementalShieldNumbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(logger.error).toHaveBeenCalled();
  });
});

describe('formatSlotDuration', () => {
  it('formats minutes as Russian duration text', () => {
    expect(formatSlotDuration(150)).toBe('2,5 часа');
    expect(formatSlotDuration(120)).toBe('2 часа');
    expect(formatSlotDuration(60)).toBe('1 час');
    expect(formatSlotDuration(90)).toBe('1,5 часа');
    expect(formatSlotDuration(300)).toBe('5 часов');
  });
});
