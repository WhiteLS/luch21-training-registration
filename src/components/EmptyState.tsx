import { CRM_FORM_URL, TEXT } from '../config';

export function EmptyState() {
  return (
    <div className="banner banner--empty" role="status">
      <p className="banner__text">{TEXT.empty}</p>
      <div className="banner__actions">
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
