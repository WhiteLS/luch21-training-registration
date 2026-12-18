import type { CSSProperties } from 'react';
import { TEXT } from '../config';
import type { LayoutShield, SectionIndex } from '../domain/types';
import { ShieldSection, type SectionContent } from './ShieldSection';

export const ROOM_PLAN_WIDTH = 1200;
export const ROOM_PLAN_HEIGHT = 2000;

type ShieldAnchorStyle = CSSProperties & { '--x': string; '--y': string };

export interface RoomPlanProps {
  readonly imageUrl: string;
  readonly shields: readonly LayoutShield[];
  readonly getContent: (shieldNumber: number, index: SectionIndex) => SectionContent;
  /** На широком экране у меток показываются блоки секций A/B; на узком — только метки. */
  readonly showOverlay: boolean;
  readonly onSlotClick: (shieldNumber: number, index: SectionIndex, time: string) => void;
  readonly onImageError: () => void;
}

export function RoomPlan({
  imageUrl,
  shields,
  getContent,
  showOverlay,
  onSlotClick,
  onImageError,
}: RoomPlanProps) {
  return (
    <div className="room-plan">
      <div className="room-plan__canvas">
        <img
          className="room-plan__image"
          src={imageUrl}
          alt={TEXT.planAlt}
          width={ROOM_PLAN_WIDTH}
          height={ROOM_PLAN_HEIGHT}
          draggable={false}
          onError={onImageError}
        />
        {shields.map((shield) => {
          const style: ShieldAnchorStyle = {
            '--x': `${shield.xPct}%`,
            '--y': `${shield.yPct}%`,
          };
          return (
            <div
              key={shield.shieldNumber}
              className={`shield-anchor shield-anchor--${shield.chipSide.toLowerCase()}`}
              style={style}
              data-shield-anchor={shield.shieldNumber}
            >
              <span className="shield-marker" aria-hidden="true">
                {shield.shieldNumber}
              </span>
              {showOverlay && (
                <div className="shield-block" data-shield-block={shield.shieldNumber}>
                  {(['A', 'B'] as const).map((index) => (
                    <ShieldSection
                      key={index}
                      shieldNumber={shield.shieldNumber}
                      index={index}
                      content={getContent(shield.shieldNumber, index)}
                      wrapChips={false}
                      onSlotClick={onSlotClick}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
