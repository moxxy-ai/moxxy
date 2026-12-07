import { useCallback, useMemo, useRef, type MouseEvent } from 'react';
import { useCopy } from '@/lib/useCopy';
import { pushToast } from '@/notices/toast-store';
import type { MenuEntry } from '@/shell/menu/PopoverMenu';
import type { Popover } from '@/shell/menu/usePopover';
import { usePointerMenu } from '@/shell/menu/usePointerMenu';

const MENU_WIDTH = 160;

/** A right-click here belongs to the field: its own text, its own menu. */
const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

export interface SelectionMenu {
  /** For the chat's container. */
  readonly onContextMenu: (event: MouseEvent<HTMLElement>) => void;
  readonly popover: Popover<HTMLElement, HTMLDivElement>;
  readonly entries: ReadonlyArray<MenuEntry>;
}

/**
 * The text selected inside `container`, as the browser's own Copy would put
 * it on the clipboard (`Selection.toString()`: the words shown, line breaks
 * between blocks, no Markdown); null when nothing there is selected.
 */
function selectedTextIn(container: HTMLElement): string | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const inside = [selection.anchorNode, selection.focusNode].some((node) => node !== null && container.contains(node));
  if (!inside) return null;
  const text = selection.toString();
  return text.trim() === '' ? null : text;
}

/**
 * Right-click a selection in the chat for a small menu at the pointer whose
 * Copy puts exactly the selected text on the clipboard. A right-click that
 * something else already handled (a link opens its own menu), one in a text
 * field, or one with nothing selected is left alone. When the clipboard
 * refuses the text, a toast says so.
 */
export function useSelectionMenu(): SelectionMenu {
  const popover = usePointerMenu({ width: MENU_WIDTH });
  const { openAt } = popover;
  const { copy } = useCopy();
  const text = useRef('');

  const onContextMenu = useCallback(
    (event: MouseEvent<HTMLElement>): void => {
      if (event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest(EDITABLE)) return;
      const selected = selectedTextIn(event.currentTarget);
      if (selected === null) return;
      event.preventDefault();
      text.current = selected;
      openAt(event);
    },
    [openAt],
  );

  const entries = useMemo<ReadonlyArray<MenuEntry>>(
    () => [
      {
        id: 'copy',
        label: 'Copy',
        icon: 'copy',
        onSelect: () => {
          void copy(text.current).then((took) => {
            if (took) return;
            pushToast({
              id: 'chat-selection-copy',
              tone: 'error',
              title: 'Couldn’t copy the selection',
              body: 'The clipboard did not take it. Try again, or use the keyboard shortcut.',
            });
          });
        },
      },
    ],
    [copy],
  );

  return { onContextMenu, popover, entries };
}
