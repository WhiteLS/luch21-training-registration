import { CRM_FORM_URL, TEXT } from '../config';

export interface ErrorBannerProps {
  readonly onRetry: () => void;
}

export function ErrorBanner({ onRetry }: ErrorBannerProps) {
  return (
    <div className="banner banner--error" role="alert">
      <p className="banner__text">{TEXT.error}</p>
      <div className="banner__actions">
        <button type="button" className="button button--primary" onClick={onRetry}>
          {TEXT.retry}
        </button>
        <a
          className="link"
          href={CRM_FORM_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          {TEXT.openForm}
        </a>
      </div>
    </div>
  );
}
