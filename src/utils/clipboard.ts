/**
 * Копирует текст в буфер обмена, если это доступно. Отказ разрешения или отсутствие Clipboard API
 * не считается ошибкой сценария: CRM-форма всё равно откроется (spec §4.3, 8a).
 */
export function copyTextToClipboard(text: string): void {
  try {
    if (typeof navigator === 'undefined') return;
    const clipboard = navigator.clipboard;
    if (!clipboard || typeof clipboard.writeText !== 'function') return;
    void clipboard.writeText(text).catch(() => undefined);
  } catch {
    // Копирование недоступно — пользователь получит подсказку в тосте.
  }
}
