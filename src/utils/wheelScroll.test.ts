import { describe, expect, it, vi } from 'vitest';
import { handleHorizontalWheel } from './wheelScroll';

interface FakeRow {
  element: HTMLElement;
  getScrollLeft: () => number;
}

function makeRow(options: { clientWidth: number; scrollWidth: number; clientHeight?: number }): FakeRow {
  let scrollLeft = 0;
  const element = {
    clientWidth: options.clientWidth,
    scrollWidth: options.scrollWidth,
    clientHeight: options.clientHeight ?? 44,
    get scrollLeft() {
      return scrollLeft;
    },
    set scrollLeft(value: number) {
      scrollLeft = value;
    },
  } as unknown as HTMLElement;
  return { element, getScrollLeft: () => scrollLeft };
}

function makeWheel(init: {
  deltaY: number;
  deltaMode?: number;
  ctrlKey?: boolean;
}): WheelEvent & { preventDefault: ReturnType<typeof vi.fn> } {
  const event = {
    deltaY: init.deltaY,
    deltaMode: init.deltaMode ?? 0,
    ctrlKey: init.ctrlKey ?? false,
    defaultPrevented: false,
    preventDefault: vi.fn(),
  };
  event.preventDefault.mockImplementation(() => {
    event.defaultPrevented = true;
  });
  return event as unknown as WheelEvent & { preventDefault: ReturnType<typeof vi.fn> };
}

describe('handleHorizontalWheel', () => {
  it('колесо вниз прокручивает вправо, колесо вверх — влево', () => {
    const row = makeRow({ clientWidth: 200, scrollWidth: 600 });

    const down = makeWheel({ deltaY: 120 });
    handleHorizontalWheel(row.element, down);
    expect(down.preventDefault).toHaveBeenCalledTimes(1);
    expect(row.getScrollLeft()).toBe(120);

    const downAgain = makeWheel({ deltaY: 80 });
    handleHorizontalWheel(row.element, downAgain);
    expect(row.getScrollLeft()).toBe(200);

    const up = makeWheel({ deltaY: -50 });
    handleHorizontalWheel(row.element, up);
    expect(up.preventDefault).toHaveBeenCalledTimes(1);
    expect(row.getScrollLeft()).toBe(150);
  });

  it('учитывает deltaMode: строки и страницы', () => {
    const linesRow = makeRow({ clientWidth: 200, scrollWidth: 600, clientHeight: 44 });
    handleHorizontalWheel(linesRow.element, makeWheel({ deltaY: 3, deltaMode: 1 }));
    expect(linesRow.getScrollLeft()).toBe(48);

    const pagesRow = makeRow({ clientWidth: 200, scrollWidth: 600, clientHeight: 44 });
    handleHorizontalWheel(pagesRow.element, makeWheel({ deltaY: 1, deltaMode: 2 }));
    expect(pagesRow.getScrollLeft()).toBe(44);
  });

  it('не перехватывает колесо, если строка не переполнена по ширине', () => {
    const row = makeRow({ clientWidth: 400, scrollWidth: 400 });
    const event = makeWheel({ deltaY: 120 });
    handleHorizontalWheel(row.element, event);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(row.getScrollLeft()).toBe(0);
  });

  it('не перехватывает горизонтальный жест (deltaY = 0) и Ctrl+wheel (pinch-zoom)', () => {
    const row = makeRow({ clientWidth: 200, scrollWidth: 600 });

    const horizontal = makeWheel({ deltaY: 0 });
    handleHorizontalWheel(row.element, horizontal);
    expect(horizontal.preventDefault).not.toHaveBeenCalled();
    expect(row.getScrollLeft()).toBe(0);

    const pinch = makeWheel({ deltaY: 120, ctrlKey: true });
    handleHorizontalWheel(row.element, pinch);
    expect(pinch.preventDefault).not.toHaveBeenCalled();
    expect(row.getScrollLeft()).toBe(0);
  });
});
