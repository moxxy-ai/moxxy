/** The part of a textarea key event a composer menu reads. */
export interface MenuKey {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly nativeEvent: { readonly isComposing: boolean };
  preventDefault(): void;
}

/** What an open word menu (@ skills, # chats) needs to take its keys. */
export interface KeyedMenu {
  readonly open: boolean;
  move(delta: 1 | -1): void;
  dismiss(): void;
}

/**
 * The keys an open word menu takes before the composer: the arrows move, Enter
 * or Tab pick, Escape closes it. True when the composer must not handle the key.
 */
export function handleMenuKey(menu: KeyedMenu, event: MenuKey, pick: () => void): boolean {
  if (!menu.open || event.nativeEvent.isComposing) return false;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    menu.move(event.key === 'ArrowDown' ? 1 : -1);
    return true;
  }
  if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
    event.preventDefault();
    pick();
    return true;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    menu.dismiss();
    return true;
  }
  return false;
}
