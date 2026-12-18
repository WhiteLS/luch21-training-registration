import { CLUB_TIMEZONE, RESOURCE_IDS } from '../config';
import { InvalidResponseError } from './errors';
import { isValidTimeZone } from './time';
import type { ResourceInfo, SlotRange } from './types';

const KNOWN_RESOURCE_IDS: ReadonlySet<number> = new Set(RESOURCE_IDS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseSlotRange(raw: unknown): SlotRange | null {
  if (!isRecord(raw)) return null;
  const { from, to, timezone } = raw;
  if (typeof from !== 'number' || !Number.isFinite(from)) return null;
  if (typeof to !== 'number' || !Number.isFinite(to)) return null;
  if (typeof timezone !== 'string' || !isValidTimeZone(timezone)) return null;
  return { from, to, timezone };
}

/**
 * Разбор ответа getResources. Имена ресурсов Битрикс24 не используются — только id, slotSize и
 * slotRanges. Некорректные записи игнорируются с сообщением в консоль (без ПДн).
 */
export function parseResources(
  raw: unknown,
  logger: Pick<Console, 'error'> = console,
): Map<number, ResourceInfo> {
  if (!Array.isArray(raw)) {
    throw new InvalidResponseError('getResources', 'data не является массивом');
  }

  const result = new Map<number, ResourceInfo>();

  for (const entry of raw) {
    if (!isRecord(entry)) {
      logger.error('[LUCH21] getResources: некорректная запись ресурса проигнорирована');
      continue;
    }

    const id = entry.id;
    if (typeof id !== 'number' || !Number.isInteger(id) || !KNOWN_RESOURCE_IDS.has(id)) {
      logger.error('[LUCH21] getResources: неизвестный идентификатор ресурса проигнорирован');
      continue;
    }

    if (result.has(id)) {
      logger.error(`[LUCH21] getResources: дублирующийся ресурс ${id} проигнорирован`);
      continue;
    }

    const { slotSize, slotRanges } = entry;
    if (
      typeof slotSize !== 'number' ||
      !Number.isFinite(slotSize) ||
      slotSize <= 0 ||
      !Array.isArray(slotRanges)
    ) {
      logger.error(`[LUCH21] getResources: некорректные параметры ресурса ${id} проигнорированы`);
      continue;
    }

    const validRanges: SlotRange[] = [];
    for (const rangeRaw of slotRanges) {
      const range = parseSlotRange(rangeRaw);
      if (range) {
        validRanges.push(range);
      } else {
        logger.error(`[LUCH21] getResources: некорректный рабочий диапазон ресурса ${id} проигнорирован`);
      }
    }

    if (validRanges.length === 0) {
      logger.error(`[LUCH21] getResources: у ресурса ${id} нет корректных slotRanges, запись проигнорирована`);
      continue;
    }

    result.set(id, { id, slotSize, slotRanges: validRanges });
  }

  return result;
}

/** Первый по порядку RESOURCE_IDS ресурс — источник slotSize и часового пояса для подписей. */
export function getPrimaryResource(resources: ReadonlyMap<number, ResourceInfo>): ResourceInfo | null {
  for (const id of RESOURCE_IDS) {
    const resource = resources.get(id);
    if (resource) return resource;
  }
  return null;
}

export function getResourceTimeZone(resource: ResourceInfo): string {
  const range = resource.slotRanges.find((item) => isValidTimeZone(item.timezone));
  return range ? range.timezone : CLUB_TIMEZONE;
}
