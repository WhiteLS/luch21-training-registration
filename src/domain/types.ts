export type SectionIndex = 'A' | 'B';

export type ChipSide = 'LEFT' | 'RIGHT' | 'TOP' | 'BOTTOM';

export interface WorkInterval {
  /** Начало интервала, Unix-время в секундах UTC. */
  readonly fromTs: number;
  /** Конец интервала, Unix-время в секундах UTC. */
  readonly toTs: number;
}

export interface OccupancyInterval {
  readonly resourcesIds: readonly number[];
  readonly fromTs: number;
  readonly toTs: number;
}

export interface SlotRange {
  /** Начало рабочего интервала, минут от полуночи. */
  readonly from: number;
  /** Конец рабочего интервала, минут от полуночи. */
  readonly to: number;
  readonly timezone: string;
}

export interface ResourceInfo {
  readonly id: number;
  /** Длительность слота, мин. */
  readonly slotSize: number;
  readonly slotRanges: readonly SlotRange[];
}

export interface FreeSlot {
  /** Время начала слота, Unix-время в мс UTC. */
  readonly startMs: number;
  /** Время начала в часовом поясе ресурса, «ЧЧ:ММ». */
  readonly time: string;
}

export interface LayoutShield {
  readonly shieldNumber: number;
  readonly xPct: number;
  readonly yPct: number;
  readonly chipSide: ChipSide;
}

export interface LayoutSection {
  readonly shieldNumber: number;
  readonly index: SectionIndex;
  readonly resourceId: number;
}

export interface ParsedRoomLayout {
  readonly image: string;
  readonly shields: readonly LayoutShield[];
  readonly sections: readonly LayoutSection[];
  /** Щиты, которые нужно показать в резервном списке на широком экране (некорректные записи layout). */
  readonly supplementalShieldNumbers: readonly number[];
}
