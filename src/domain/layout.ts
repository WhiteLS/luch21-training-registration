import { SHIELD_NUMBERS } from '../config';
import type {
  ChipSide,
  LayoutSection,
  LayoutShield,
  ParsedRoomLayout,
  SectionIndex,
} from './types';

const CHIP_SIDES: readonly ChipSide[] = ['LEFT', 'RIGHT', 'TOP', 'BOTTOM'];
const SECTION_INDEXES: readonly SectionIndex[] = ['A', 'B'];
const DEFAULT_IMAGE = 'img/room-plan.svg';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isChipSide(value: unknown): value is ChipSide {
  return typeof value === 'string' && (CHIP_SIDES as readonly string[]).includes(value);
}

function isSectionIndex(value: unknown): value is SectionIndex {
  return typeof value === 'string' && (SECTION_INDEXES as readonly string[]).includes(value);
}

function isShieldNumber(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= SHIELD_NUMBERS[SHIELD_NUMBERS.length - 1]
  );
}

function isPercent(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;
}

const shieldY = [8, 14.85, 21.65, 28.5, 35.35, 42.15, 49, 55.85, 62.65, 69.5, 76.35, 83.15, 90];

const SECTION_MAPPING: readonly (readonly [number, number, number])[] = [
  [1, 38, 40],
  [2, 42, 44],
  [3, 46, 48],
  [4, 50, 52],
  [5, 54, 56],
  [6, 58, 60],
  [7, 62, 64],
  [8, 66, 70],
  [9, 72, 74],
  [10, 76, 78],
  [11, 80, 82],
  [12, 160, 162],
  [13, 164, 168],
];

/** Резервная копия public/data/room-layout.json на случай недоступности файла конфигурации. */
export const DEFAULT_ROOM_LAYOUT: {
  readonly image: string;
  readonly shields: readonly LayoutShield[];
  readonly sections: readonly LayoutSection[];
} = {
  image: DEFAULT_IMAGE,
  shields: SHIELD_NUMBERS.map((shieldNumber, index) => ({
    shieldNumber,
    xPct: 88,
    yPct: shieldY[index] ?? 50,
    chipSide: 'LEFT' as const,
  })),
  sections: SECTION_MAPPING.flatMap(([shieldNumber, resourceA, resourceB]) => [
    { shieldNumber, index: 'A' as const, resourceId: resourceA },
    { shieldNumber, index: 'B' as const, resourceId: resourceB },
  ]),
};

/**
 * Валидация конфигурации раскладки (spec §4.5, §8 п.23).
 * Некорректная запись игнорируется с сообщением в консоль; соответствующий щит попадает в
 * supplementalShieldNumbers и показывается в резервном списке карточек.
 */
export function parseRoomLayout(
  raw: unknown,
  logger: Pick<Console, 'error'> = console,
): ParsedRoomLayout {
  const root = isRecord(raw) ? raw : {};
  if (!isRecord(raw)) {
    logger.error('[LUCH21] room-layout.json: корневой объект некорректен');
  }

  let image = DEFAULT_IMAGE;
  if (typeof root.image === 'string' && root.image.trim().length > 0) {
    image = root.image;
  } else {
    logger.error('[LUCH21] room-layout.json: некорректное поле image, использовано значение по умолчанию');
  }

  const shields: LayoutShield[] = [];
  const seenShieldNumbers = new Set<number>();

  if (!Array.isArray(root.shields)) {
    if (root.shields !== undefined) {
      logger.error('[LUCH21] room-layout.json: поле shields не является массивом');
    }
  } else {
    for (const entry of root.shields) {
      if (!isRecord(entry)) {
        logger.error('[LUCH21] room-layout.json: некорректная запись shields проигнорирована');
        continue;
      }
      const { shieldNumber, xPct, yPct, chipSide } = entry;
      if (
        !isShieldNumber(shieldNumber) ||
        seenShieldNumbers.has(shieldNumber) ||
        !isPercent(xPct) ||
        !isPercent(yPct) ||
        !isChipSide(chipSide)
      ) {
        logger.error(
          `[LUCH21] room-layout.json: некорректная запись метки щита проигнорирована (shieldNumber=${String(shieldNumber)})`,
        );
        continue;
      }
      seenShieldNumbers.add(shieldNumber);
      shields.push({ shieldNumber, xPct, yPct, chipSide });
    }
  }
  shields.sort((left, right) => left.shieldNumber - right.shieldNumber);

  const sections: LayoutSection[] = [];
  const seenResourceIds = new Set<number>();
  const seenSectionKeys = new Set<string>();

  if (!Array.isArray(root.sections)) {
    if (root.sections !== undefined) {
      logger.error('[LUCH21] room-layout.json: поле sections не является массивом');
    }
  } else {
    for (const entry of root.sections) {
      if (!isRecord(entry)) {
        logger.error('[LUCH21] room-layout.json: некорректная запись sections проигнорирована');
        continue;
      }
      const { shieldNumber, index, resourceId } = entry;
      const key = `${String(shieldNumber)}:${String(index)}`;
      const valid =
        isShieldNumber(shieldNumber) &&
        isSectionIndex(index) &&
        typeof resourceId === 'number' &&
        Number.isInteger(resourceId) &&
        resourceId > 0 &&
        !seenResourceIds.has(resourceId) &&
        !seenSectionKeys.has(key);
      if (!valid) {
        logger.error(
          `[LUCH21] room-layout.json: некорректная запись секции проигнорирована (shieldNumber=${String(shieldNumber)}, index=${String(index)})`,
        );
        continue;
      }
      seenResourceIds.add(resourceId);
      seenSectionKeys.add(key);
      sections.push({ shieldNumber, index, resourceId });
    }
  }
  sections.sort(
    (left, right) =>
      left.shieldNumber - right.shieldNumber || left.index.localeCompare(right.index),
  );

  const validShieldNumbers = new Set(shields.map((item) => item.shieldNumber));
  const validSectionKeys = new Set(sections.map((item) => `${item.shieldNumber}:${item.index}`));
  const supplementalShieldNumbers = SHIELD_NUMBERS.filter(
    (shieldNumber) =>
      !validShieldNumbers.has(shieldNumber) ||
      !validSectionKeys.has(`${shieldNumber}:A`) ||
      !validSectionKeys.has(`${shieldNumber}:B`),
  );

  return { image, shields, sections, supplementalShieldNumbers };
}
