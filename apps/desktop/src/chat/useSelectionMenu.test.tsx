import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useSelectionMenu } from './useSelectionMenu';

const writeText = vi.fn(async (_text: string) => undefined);

function Harness(): JSX.Element {
  const { onContextMenu, menu } = useSelectionMenu();
  return (
    <div onContextMenu={onContextMenu}>
      <span data-testid="target">Początek. Skopiuj tylko ten fragment. Koniec.</span>
      {menu}
    </div>
  );
}

function select(from: number, to: number): void {
  const range = document.createRange();
  const target = screen.getByTestId('target');
  range.setStart(target.firstChild as Node, from);
  range.setEnd(target.firstChild as Node, to);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

beforeEach(() => {
  writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(() => {
  window.getSelection()?.removeAllRanges();
});

describe('useSelectionMenu', () => {
  it('opens a Copy menu at the pointer when text is selected', () => {
    render(<Harness />);
    select(10, 37); // "Skopiuj tylko ten fragment."
    fireEvent.contextMenu(screen.getByTestId('target'), { clientX: 100, clientY: 200 });
    const menu = screen.getByRole('menu');
    expect(menu.style.position).toBe('fixed');
    expect(menu.style.left).toBe('100px');
    expect(menu.style.top).toBe('206px'); // 200 + a 6px gap
    expect(screen.getByRole('menuitem', { name: 'Copy' })).toBeInTheDocument();
  });

  it('copies exactly the selected text', () => {
    render(<Harness />);
    select(10, 37); // "Skopiuj tylko ten fragment."
    fireEvent.contextMenu(screen.getByTestId('target'), { clientX: 100, clientY: 200 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith('Skopiuj tylko ten fragment.');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('leaves the default alone when nothing is selected', () => {
    render(<Harness />);
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    screen.getByTestId('target').dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes on Escape without touching the clipboard', () => {
    render(<Harness />);
    select(10, 37); // "Skopiuj tylko ten fragment."
    fireEvent.contextMenu(screen.getByTestId('target'), { clientX: 100, clientY: 200 });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(writeText).not.toHaveBeenCalled();
  });
});