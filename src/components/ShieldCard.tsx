import type { SectionIndex } from '../domain/types';
import { ShieldSection, type SectionContent } from './ShieldSection';

export interface ShieldCardProps {
  readonly shieldNumber: number;
  readonly sections: Readonly<Record<SectionIndex, SectionContent>>;
  readonly onSlotClick: (shieldNumber: number, index: SectionIndex, time: string) => void;
}

export function ShieldCard({ shieldNumber, sections, onSlotClick }: ShieldCardProps) {
  return (
    <article className="shield-card" data-shield-card={shieldNumber} aria-label={`Щит ${shieldNumber}`}>
      <h2 className="shield-card__title">Щит {shieldNumber}</h2>
      <div className="shield-card__sections">
        <ShieldSection
          shieldNumber={shieldNumber}
          index="A"
          content={sections.A}
          wrapChips
          onSlotClick={onSlotClick}
        />
        <ShieldSection
          shieldNumber={shieldNumber}
          index="B"
          content={sections.B}
          wrapChips
          onSlotClick={onSlotClick}
        />
      </div>
    </article>
  );
}
