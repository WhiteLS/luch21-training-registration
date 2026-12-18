import { useRef, type ChangeEvent } from 'react';
import { TEXT, TIME_FILTER_STEP_MIN } from '../config';
import { isTimeOnStep, listTimesWithStep } from '../domain/time';

export interface TimeFilterProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
}

const TIME_OPTIONS = listTimesWithStep(TIME_FILTER_STEP_MIN);

export function TimeFilter({ value, onChange }: TimeFilterProps) {
  const selectRef = useRef<HTMLSelectElement | null>(null);
  const active = isTimeOnStep(value, TIME_FILTER_STEP_MIN);

  const handleChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    const next = event.target.value;
    onChange(next === '' || isTimeOnStep(next, TIME_FILTER_STEP_MIN) ? next : '');
  };

  const handleReset = (): void => {
    onChange('');
    selectRef.current?.focus();
  };

  return (
    <section className="time-filter" aria-label="Фильтр по времени">
      <label className="time-filter__label" htmlFor="time-filter-input">
        {TEXT.timeFilterLabel}
      </label>
      <select
        ref={selectRef}
        id="time-filter-input"
        className="time-filter__input time-filter__select"
        value={active ? value : ''}
        aria-describedby="time-filter-hint"
        onChange={handleChange}
      >
        <option value="">{TEXT.timeFilterAny}</option>
        {TIME_OPTIONS.map((time) => (
          <option key={time} value={time}>
            {time}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="time-filter__clear"
        onClick={handleReset}
        disabled={!active}
      >
        {TEXT.timeFilterReset}
      </button>
      <p id="time-filter-hint" className="time-filter__hint" aria-live="polite">
        {active ? TEXT.timeFilterHintActive : TEXT.timeFilterHintEmpty}
      </p>
    </section>
  );
}
