import { useEffect, useRef, useSyncExternalStore } from 'react';
import { defaultBitrixClient, type BitrixClient } from '../api/bitrixClient';
import { ScheduleStore, type ScheduleSnapshot } from '../state/ScheduleStore';

export interface UseScheduleResult {
  readonly snapshot: ScheduleSnapshot;
  readonly selectDate: (date: string) => void;
  readonly retryInitial: () => void;
  readonly retryDate: () => void;
}

export function useSchedule(
  client: BitrixClient = defaultBitrixClient,
  clock: () => number = Date.now,
): UseScheduleResult {
  const storeRef = useRef<ScheduleStore | null>(null);
  if (storeRef.current === null) {
    storeRef.current = new ScheduleStore(client, { clock });
  }
  const store = storeRef.current;
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  useEffect(() => {
    store.start();
    return () => {
      store.dispose();
    };
  }, [store]);

  return {
    snapshot,
    selectDate: store.selectDate,
    retryInitial: store.retryInitial,
    retryDate: store.retryDate,
  };
}
