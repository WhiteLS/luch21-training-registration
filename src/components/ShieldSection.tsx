import { useEffect, useRef } from 'react';
import { TEXT } from '../config';
import type { FreeSlot, SectionIndex } from '../domain/types';
import { handleHorizontalWheel } from '../utils/wheelScroll';

export type SectionContent =
  | { readonly kind: 'skeleton' }
  | { readonly kind: 'slots'; readonly slots: readonly FreeSlot[] }
  | { readonly kind: 'no-time' }
  | { readonly kind: 'no-time-range' }
  | { readonly kind: 'no-data' };

export interface ShieldSectionProps {
  readonly shieldNumber: number;
  readonly index: SectionIndex;
  readonly content: SectionContent;
  /** В карточках списка чипы переносятся; на схеме — горизонтальная прокрутка в одну строку. */
  readonly wrapChips: boolean;
  readonly onSlotClick: (shieldNumber: number, index: SectionIndex, time: string) => void;
}

const SKELETON_CHIPS = [0, 1, 2] as const;

export function ShieldSection({
  shieldNumber,
  index,
  content,
  wrapChips,
  onSlotClick,
}: ShieldSectionProps) {
  const groupRef = useRef<HTMLDivElement | null>(null);
  const slotsRowRef = useRef<HTMLDivElement | null>(null);
  const hasSlots = content.kind === 'slots';

  useEffect(() => {
    if (!hasSlots) return undefined;
    const group = groupRef.current;
    if (!group) return undefined;

    const onWheel = (event: WheelEvent): void => {
      const row = slotsRowRef.current;
      if (row) {
        handleHorizontalWheel(row, event);
      }
    };

    // preventDefault работает только у non-passive обработчика, поэтому нативный addEventListener.
    // Слушаем всю секцию (заголовок A/B + строка чипов), но прокручиваем строку доступного времени.
    group.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      group.removeEventListener('wheel', onWheel);
    };
  }, [hasSlots]);

  return (
    <div
      ref={groupRef}
      className={`section-group${wrapChips ? ' section-group--wrap' : ''}`}
      role="group"
      aria-label={`Щит ${shieldNumber}, секция ${index}`}
      data-shield={shieldNumber}
      data-section={index}
    >
      <div className="section-group__head" data-section-head="true">
        <span className="section-tag">{index}</span>
      </div>

      {(content.kind === 'no-time' ||
        content.kind === 'no-time-range' ||
        content.kind === 'no-data') && (
        <div className="section-note" data-section-note="true">
          {content.kind === 'no-time'
            ? TEXT.noTime
            : content.kind === 'no-time-range'
              ? TEXT.noTimeInRange
              : TEXT.noData}
        </div>
      )}

      {content.kind === 'skeleton' && (
        <div className="chips-row" aria-hidden="true">
          {SKELETON_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              className="chip chip--skeleton"
              data-skeleton-chip="true"
              disabled
              tabIndex={-1}
            />
          ))}
        </div>
      )}

      {content.kind === 'slots' && (
        <div className="chips-row" data-slots-row="true" ref={slotsRowRef}>
          {content.slots.map((slot) => (
            <button
              key={slot.startMs}
              type="button"
              className="chip"
              data-shield={shieldNumber}
              data-section={index}
              data-time={slot.time}
              title={`Щит ${shieldNumber}${index}, ${slot.time}`}
              onClick={() => onSlotClick(shieldNumber, index, slot.time)}
            >
              {slot.time}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
