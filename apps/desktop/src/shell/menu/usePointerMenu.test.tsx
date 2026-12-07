import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PopoverMenu } from './PopoverMenu';
import { usePointerMenu } from './usePointerMenu';

/**
 * A menu drawn where the pointer was, not beside a control: a context menu.
 * jsdom has no layout, so the window size and, where it matters, the menu's
 * own height are the geometry supplied here.
 */

function Harness(): JSX.Element {
  const menu = usePointerMenu({ width: 160 });
  return (
    <>
      <div data-testid="surface" onContextMenu={(e) => menu.openAt(e)}>
        text
      </div>
      <button type="button">elsewhere</button>
      <PopoverMenu
        popover={menu}
        label="Context"
        entries={[
          { id: 'one', label: 'One', onSelect: () => undefined },
          { id: 'two', label: 'Two', onSelect: () => undefined },
        ]}
      />
    </>
  );
}

const surface = (): HTMLElement => screen.getByTestId('surface');
const openAt = (clientX: number, clientY: number): HTMLElement => {
  fireEvent.contextMenu(surface(), { clientX, clientY });
  return screen.getByRole('menu', { name: 'Context' });
};

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
  render(<Harness />);
});
afterEach(cleanup);

describe('usePointerMenu', () => {
  it('opens just below the pointer and grows from its top-left corner', () => {
    const menu = openAt(100, 200);
    expect(menu.style.position).toBe('fixed');
    expect(menu.style.left).toBe('100px');
    expect(menu.style.top).toBe('206px'); // 200 + a 6px gap
    expect(menu.style.width).toBe('160px');
    expect(menu.style.transformOrigin).toBe('top left');
  });

  it('stays inside the window at its right edge', () => {
    const menu = openAt(990, 200);
    expect(menu.style.left).toBe('832px'); // 1000 − 160 − an 8px margin
  });

  it('opens above the pointer when there is no room below it', () => {
    const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'getBoundingClientRect');
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.getAttribute('role') === 'menu') {
        const top = Number.parseFloat(this.style.top || '0');
        return { top, bottom: top + 80, left: 0, right: 160, width: 160, height: 80, x: 0, y: top } as DOMRect;
      }
      return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0 } as DOMRect;
    };
    try {
      const menu = openAt(100, 760);
      expect(menu.style.top).toBe('674px'); // 760 − a 6px gap − its 80px height
      expect(menu.style.transformOrigin).toBe('bottom left');
    } finally {
      if (height) Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', height);
    }
  });

  it('takes focus on its first item, so the keyboard can use it', () => {
    openAt(100, 200);
    expect(screen.getByRole('menuitem', { name: 'One' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' });
    expect(screen.getByRole('menuitem', { name: 'Two' })).toHaveFocus();
  });

  it('closes on Escape', () => {
    openAt(100, 200);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes on a press outside it, but not on one inside it', () => {
    openAt(100, 200);
    fireEvent.mouseDown(screen.getByRole('menuitem', { name: 'One' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('button', { name: 'elsewhere' }));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes when the person scrolls with the wheel, resizes the window or leaves it', () => {
    openAt(100, 200);
    fireEvent.wheel(surface());
    expect(screen.queryByRole('menu')).toBeNull();
    openAt(100, 200);
    fireEvent(window, new Event('resize'));
    expect(screen.queryByRole('menu')).toBeNull();
    openAt(100, 200);
    fireEvent(window, new Event('blur'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes when an item is chosen', () => {
    openAt(100, 200);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Two' }));
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
