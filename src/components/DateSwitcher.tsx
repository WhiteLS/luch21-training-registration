import { formatDatePill } from '../domain/time';

export interface DateSwitcherProps {
  readonly dates: readonly string[];
  readonly selectedDate: string;
  readonly isLoading: boolean;
  readonly onSelect: (date: string) => void;
}

export function DateSwitcher({ dates, selectedDate, isLoading, onSelect }: DateSwitcherProps) {
  return (
    <nav className="date-switcher" aria-label="Выбор даты">
      <ul className="date-switcher__list">
        {dates.map((date) => {
          const selected = date === selectedDate;
          const showSpinner = selected && isLoading;
          return (
            <li key={date}>
              <button
                type="button"
                className={`date-pill${selected ? ' date-pill--selected' : ''}`}
                aria-pressed={selected}
                aria-busy={showSpinner ? true : undefined}
                data-date={date}
                onClick={() => onSelect(date)}
              >
                <span>{formatDatePill(date)}</span>
                {showSpinner && (
                  <span
                    className="date-pill__spinner"
                    data-date-spinner="true"
                    aria-hidden="true"
                  />
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
