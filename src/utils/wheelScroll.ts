/**
 * Преобразует вертикальное колесо мыши в горизонтальную прокрутку строки доступного времени:
 * колесо вниз (deltaY > 0) — вправо, колесо вверх (deltaY < 0) — влево.
 *
 * Если строка не переполнена по горизонтали, событие не перехватывается — работает обычная
 * вертикальная прокрутка страницы. Горизонтальный жест (deltaY === 0) и Ctrl+wheel (pinch-zoom)
 * также не перехватываются.
 */
export function handleHorizontalWheel(element: HTMLElement, event: WheelEvent): void {
  if (event.ctrlKey) return;
  if (event.deltaY === 0) return;
  if (element.scrollWidth <= element.clientWidth + 1) return;

  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1;
  const delta = event.deltaY * unit;
  if (delta === 0) return;

  event.preventDefault();
  element.scrollLeft += delta;
}
