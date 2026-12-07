import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useMenuKeyboard } from '../useMenuKeyboard';
import type { Popover } from './usePopover';

export interface PointerMenuOptions {
  readonly width: number;
}

/** Where a context menu was asked for, in window coordinates. */
export interface PointerPoint {
  readonly clientX: number;
  readonly clientY: number;
}

/** A {@link Popover} with no anchor control: it opens where the pointer was. */
export interface PointerMenu extends Popover<HTMLElement, HTMLDivElement> {
  readonly openAt: (point: PointerPoint) => void;
}

const GAP = 6;
const MARGIN = 8;

function below({ clientX, clientY }: PointerPoint, width: number): CSSProperties {
  const viewportWidth = window.innerWidth || document.documentElement.clientWidth || width;
  return {
    position: 'fixed',
    left: Math.min(Math.max(MARGIN, clientX), Math.max(MARGIN, viewportWidth - width - MARGIN)),
    top: clientY + GAP,
    width,
    transformOrigin: 'top left',
  };
}

/**
 * A context menu: drawn at the pointer rather than beside a control, then
 * the same as every other menu ({@link PopoverMenu} draws it, and focus and
 * arrow keys come from {@link useMenuKeyboard}). It opens below the pointer,
 * or above when the window has no room for it below.
 *
 * Nothing anchors it, so it closes instead of following the page: on a press
 * outside it, Escape, the wheel, a resize, or the window losing focus. A
 * scroll alone does not close it: a streaming answer scrolls the chat by
 * itself.
 */
export function usePointerMenu({ width }: PointerMenuOptions): PointerMenu {
  const anchorRef = useRef<HTMLElement>(null);
  const [point, setPoint] = useState<PointerPoint | null>(null);
  const [style, setStyle] = useState<CSSProperties | null>(null);
  const open = point !== null;
  const menuRef = useMenuKeyboard<HTMLDivElement>(open);

  const close = useCallback((): void => {
    setPoint(null);
    setStyle(null);
  }, []);

  const openAt = useCallback(
    ({ clientX, clientY }: PointerPoint): void => {
      const at = { clientX, clientY };
      setPoint(at);
      setStyle(below(at, width));
    },
    [width],
  );

  // A menu has no anchor control to toggle from; asked again, it closes.
  const toggle = useCallback((): void => close(), [close]);

  // Measured once it is drawn: flip above the pointer when it would run off
  // the bottom of the window.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!point || !menu) return;
    const { height } = menu.getBoundingClientRect();
    const fitsBelow = point.clientY + GAP + height <= window.innerHeight - MARGIN;
    if (fitsBelow) return;
    setStyle((s) =>
      s ? { ...s, top: Math.max(MARGIN, point.clientY - GAP - height), transformOrigin: 'bottom left' } : s,
    );
  }, [point, menuRef]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent): void => {
      if (menuRef.current?.contains(e.target as Node)) return;
      close();
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('wheel', close, { capture: true, passive: true });
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('wheel', close, { capture: true });
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
    };
  }, [open, close, menuRef]);

  return { open, instant: false, anchorRef, menuRef, style, toggle, close, openAt };
}
