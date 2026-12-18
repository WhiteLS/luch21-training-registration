import { useEffect, useRef, useState } from 'react';
import { defaultBitrixClient, type BitrixClient } from './api/bitrixClient';
import { DateSwitcher } from './components/DateSwitcher';
import { EmptyState } from './components/EmptyState';
import { ErrorBanner } from './components/ErrorBanner';
import { RoomPlan } from './components/RoomPlan';
import { ShieldCard } from './components/ShieldCard';
import type { SectionContent } from './components/ShieldSection';
import { TimeFilter } from './components/TimeFilter';
import { Toast } from './components/Toast';
import {
  CLUB_TIMEZONE_LABEL,
  CRM_FORM_URL,
  SHIELD_NUMBERS,
  SLOT_CLICK_LOCK_MS,
  TEXT,
  TIME_FILTER_STEP_MIN,
  TIME_FILTER_WINDOW_MIN,
  TOAST_DURATION_MS,
} from './config';
import { filterSlotsByTimeWindow } from './domain/slots';
import { formatDateDots, isTimeOnStep } from './domain/time';
import type { FreeSlot, SectionIndex } from './domain/types';
import { useMediaQuery } from './hooks/useMediaQuery';
import { useRoomLayout } from './hooks/useRoomLayout';
import { useSchedule } from './hooks/useSchedule';
import { copyTextToClipboard } from './utils/clipboard';
import { formatSlotDuration } from './utils/format';
import { resolveAssetUrl } from './utils/url';

export interface AppProps {
  readonly scheduleClient?: BitrixClient;
  readonly clock?: () => number;
}

export function App({ scheduleClient = defaultBitrixClient, clock = Date.now }: AppProps) {
  const { snapshot, selectDate, retryInitial, retryDate } = useSchedule(scheduleClient, clock);
  const layout = useRoomLayout();
  const isWide = useMediaQuery('(min-width: 900px)');

  const [filterTime, setFilterTime] = useState('');
  const [failedImageSrc, setFailedImageSrc] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const lastClickAtRef = useRef<number | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const imageUrl = resolveAssetUrl(layout.image);
  const imageFailed = failedImageSrc === imageUrl;

  const sectionsByKey = new Map<string, number>();
  for (const section of layout.sections) {
    sectionsByKey.set(`${section.shieldNumber}:${section.index}`, section.resourceId);
  }

  const isReadyView = snapshot.phase === 'READY' && snapshot.dateError === null;
  const timeFilterActive = isTimeOnStep(filterTime, TIME_FILTER_STEP_MIN);

  // При активном фильтре заранее считаем отфильтрованные слоты по отрисованным ресурсам,
  // чтобы одна и та же выборка использовалась и на схеме, и в карточках щитов.
  const filteredSlotsByResource = new Map<number, FreeSlot[]>();
  let hasFilteredSlots = false;
  if (isReadyView && timeFilterActive) {
    const renderedResourceIds = new Set<number>();
    for (const resourceId of sectionsByKey.values()) {
      if (snapshot.resources.has(resourceId)) renderedResourceIds.add(resourceId);
    }
    for (const resourceId of renderedResourceIds) {
      const slots = snapshot.slotsByResource.get(resourceId) ?? [];
      const filtered = filterSlotsByTimeWindow(slots, filterTime, TIME_FILTER_WINDOW_MIN);
      if (filtered.length > 0) hasFilteredSlots = true;
      filteredSlotsByResource.set(resourceId, filtered);
    }
  }

  const getContent = (shieldNumber: number, index: SectionIndex): SectionContent => {
    if (!isReadyView) {
      return { kind: 'skeleton' };
    }
    const resourceId = sectionsByKey.get(`${shieldNumber}:${index}`);
    if (resourceId === undefined || !snapshot.resources.has(resourceId)) {
      return { kind: 'no-data' };
    }
    const allSlots = snapshot.slotsByResource.get(resourceId) ?? [];
    if (allSlots.length === 0) {
      return { kind: 'no-time' };
    }
    if (!timeFilterActive) {
      return { kind: 'slots', slots: allSlots };
    }
    const filtered = filteredSlotsByResource.get(resourceId) ?? [];
    if (filtered.length === 0) {
      return { kind: 'no-time-range' };
    }
    return { kind: 'slots', slots: filtered };
  };

  const getShieldContents = (shieldNumber: number): Record<SectionIndex, SectionContent> => ({
    A: getContent(shieldNumber, 'A'),
    B: getContent(shieldNumber, 'B'),
  });

  // При отказе изображения или на узком экране (< 900 px) — все 13 карточек;
  // на широком экране с изображением — только щиты с некорректными записями layout (spec §8 п.23).
  const cardShieldNumbers: readonly number[] =
    imageFailed || !isWide ? SHIELD_NUMBERS : layout.supplementalShieldNumbers;

  // Щиты с некорректными записями layout показываются только в резервном списке карточек,
  // а не дублируются блоком на схеме (spec §8 п.23).
  const supplementalShieldSet = new Set<number>(layout.supplementalShieldNumbers);
  const roomPlanShields = layout.shields.filter(
    (shield) => !supplementalShieldSet.has(shield.shieldNumber),
  );

  const showToast = (message: string): void => {
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMessage(message);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, TOAST_DURATION_MS);
  };

  const handleSlotClick = (shieldNumber: number, index: SectionIndex, time: string): void => {
    if (!isReadyView || !snapshot.selectedDate) return;
    const now = clock();
    if (lastClickAtRef.current !== null && now - lastClickAtRef.current < SLOT_CLICK_LOCK_MS) {
      return;
    }
    lastClickAtRef.current = now;

    const dateLabel = formatDateDots(snapshot.selectedDate);
    const summary = `Щит ${shieldNumber}${index}, ${dateLabel}, ${time}`;
    copyTextToClipboard(summary);
    showToast(`${summary} — ${TEXT.toastSuffix}`);

    if (typeof window !== 'undefined' && typeof window.open === 'function') {
      window.open(CRM_FORM_URL, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className="page">
      <header className="page__header">
        <div className="page__titles">
          <h1 className="page__title">{TEXT.title}</h1>
          <p className="page__subtitle">{TEXT.subtitle}</p>
        </div>
        <p className="page__meta">
          {CLUB_TIMEZONE_LABEL} · длительность слота {formatSlotDuration(snapshot.slotSizeMin)}
        </p>
      </header>

      <main className="page__content">
        {snapshot.phase === 'LOADING' && (
          <p className="loading-text" role="status">
            {TEXT.loading}
          </p>
        )}

        {snapshot.phase === 'ERROR' && <ErrorBanner onRetry={retryInitial} />}

        {(snapshot.phase === 'READY' || snapshot.phase === 'DATE_LOADING') &&
          snapshot.dates.length > 0 && (
            <DateSwitcher
              dates={snapshot.dates}
              selectedDate={snapshot.selectedDate}
              isLoading={snapshot.isDateLoading}
              onSelect={selectDate}
            />
          )}

        {(snapshot.phase === 'READY' || snapshot.phase === 'DATE_LOADING') && (
          <TimeFilter value={filterTime} onChange={setFilterTime} />
        )}

        {snapshot.phase === 'READY' && snapshot.dateError !== null && (
          <ErrorBanner onRetry={retryDate} />
        )}

        {snapshot.phase === 'READY' && snapshot.dateError === null && snapshot.isEmpty && (
          <EmptyState />
        )}

        {isReadyView && !snapshot.isEmpty && timeFilterActive && !hasFilteredSlots && (
          <p className="filter-empty" role="status">
            {TEXT.filterEmpty}
          </p>
        )}

        {imageFailed ? (
          <p className="fallback-note" role="status">
            {TEXT.planUnavailable}
          </p>
        ) : (
          <RoomPlan
            imageUrl={imageUrl}
            shields={roomPlanShields}
            getContent={getContent}
            showOverlay={isWide}
            onSlotClick={handleSlotClick}
            onImageError={() => setFailedImageSrc(imageUrl)}
          />
        )}

        {cardShieldNumbers.length > 0 && (
          <section className="cards" aria-label="Список щитов">
            <div className="cards__grid">
              {cardShieldNumbers.map((shieldNumber) => (
                <ShieldCard
                  key={shieldNumber}
                  shieldNumber={shieldNumber}
                  sections={getShieldContents(shieldNumber)}
                  onSlotClick={handleSlotClick}
                />
              ))}
            </div>
          </section>
        )}
      </main>

      {toastMessage !== null && <Toast message={toastMessage} />}
    </div>
  );
}
