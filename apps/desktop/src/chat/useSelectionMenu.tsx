import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@moxxy/desktop-ui';

const MENU_WIDTH = 160;
const GAP = 6;
const MARGIN = 8;

/** The text the person has selected, or null when nothing is.
 *  Read through the range's cloned contents rather than `toString()`, which
 *  some engines (jsdom) resolve to the whole text node instead of the range. */
function selectedText(): string | null {
  const selection = typeof window === 'undefined' ? null : window.getSelection();
  if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const fragment = range.cloneContents();
  const holder = document.createElement('div');
  holder.appendChild(fragment);
  const text = holder.textContent ?? '';
  return text.length > 0 ? text : null;
}

/** Where the menu sits, clamped to the viewport. */
function place(x: number, y: number): CSSProperties {
  const viewportWidth = window.innerWidth || document.documentElement.clientWidth || MENU_WIDTH;
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
  const left = Math.min(Math.max(MARGIN, x), Math.max(MARGIN, viewportWidth - MENU_WIDTH - MARGIN));
  // Open below the pointer unless that would run off the bottom, then above.
  const below = y + GAP + 40; // a one-row menu is ~40px tall
  const top = below <= viewportHeight - MARGIN ? y + GAP : y - GAP - 40;
  return { position: 'fixed', left, top, width: MENU_WIDTH };
}

/**
 * A small context menu for the text selected in the chat: right-click a
 * selection and "Copy" puts exactly that visible text on the clipboard.
 *
 * The menu is anchored to the click, not to a control, so it is drawn at the
 * pointer and closes on the next mousedown anywhere outside it. A right-click
 * with no selection leaves the browser's default behaviour alone.
 */
export function useSelectionMenu(): {
  readonly onContextMenu: (event: ReactMouseEvent) => void;
  readonly menu: JSX.Element | null;
} {
  const [open, setOpen] = useState<{ style: CSSProperties; text: string } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = useCallback((): void => setOpen(null), []);

  const onContextMenu = useCallback((event: ReactMouseEvent): void => {
    const selected = selectedText();
    if (selected === null) return; // no selection: leave the default alone
    event.preventDefault();
    setOpen({ style: place(event.clientX, event.clientY), text: selected });
  }, []);

  useEffect(() => {
    if (open === null) return undefined;
    const onPointerDown = (e: MouseEvent): void => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target)) return;
      close();
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);

  const menu =
    open !== null && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label="Selection"
            className="popover"
            style={open.style}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              role="menuitem"
              className="menu__row"
              onClick={() => {
                close();
                void navigator.clipboard.writeText(open.text).catch(() => undefined);
              }}
            >
              <span className="menu__mark" aria-hidden>
                <Icon name="copy" size={15} />
              </span>
              <span className="menu__text">Copy</span>
            </button>
          </div>,
          document.body,
        )
      : null;

  return { onContextMenu, menu };
}