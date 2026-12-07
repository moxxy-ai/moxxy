import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PopoverMenu } from '@/shell/menu/PopoverMenu';
import { __resetToastsForTests, getToasts } from '@/notices/toast-store';
import { MarkdownBody } from './MarkdownBody';
import { useSelectionMenu } from './useSelectionMenu';

/**
 * Right-click a selection in the chat and "Copy" puts exactly the selected
 * text on the clipboard. The messages are the real `MarkdownBody`; the system
 * clipboard is the one thing replaced, since jsdom has none.
 */

const writeText = vi.fn(async (_text: string) => undefined);

function Harness({ markdown }: { readonly markdown?: string }): JSX.Element {
  const menu = useSelectionMenu();
  return (
    <>
      <div data-testid="chat" onContextMenu={menu.onContextMenu}>
        <span data-testid="plain">Początek. Skopiuj tylko ten fragment. Koniec.</span>
        {markdown !== undefined && <MarkdownBody text={markdown} streaming={false} />}
        <textarea data-testid="field" defaultValue="an answer being typed" />
      </div>
      <p data-testid="outside">Text outside the chat.</p>
      <PopoverMenu popover={menu.popover} label="Selection" entries={menu.entries} />
    </>
  );
}

/** Select from `from` (start of it) to the end of `to`, across nodes when needed. */
function select(from: string, to: string): void {
  const point = (needle: string, end: boolean): [Text, number] => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node as Text;
      const at = text.data.indexOf(needle);
      if (at >= 0) return [text, end ? at + needle.length : at];
    }
    throw new Error(`no text "${needle}"`);
  };
  const range = document.createRange();
  range.setStart(...point(from, false));
  range.setEnd(...point(to, true));
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function rightClick(element: Element): boolean {
  return fireEvent.contextMenu(element, { clientX: 100, clientY: 200 });
}

function copyFromMenu(): void {
  fireEvent.click(screen.getByRole('menuitem', { name: 'Copy' }));
}

beforeEach(() => {
  writeText.mockReset();
  writeText.mockImplementation(async () => undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  __resetToastsForTests();
});
afterEach(() => {
  window.getSelection()?.removeAllRanges();
  cleanup();
});

describe('useSelectionMenu', () => {
  it('opens a Copy menu at the pointer when text is selected', () => {
    render(<Harness />);
    select('Skopiuj', 'fragment.');
    rightClick(screen.getByTestId('plain'));
    const menu = screen.getByRole('menu', { name: 'Selection' });
    expect(menu.style.left).toBe('100px');
    expect(menu.style.top).toBe('206px');
    expect(screen.getByRole('menuitem', { name: 'Copy' })).toHaveFocus();
  });

  it('copies exactly the selected text', async () => {
    render(<Harness />);
    select('Skopiuj', 'fragment.');
    rightClick(screen.getByTestId('plain'));
    copyFromMenu();
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Skopiuj tylko ten fragment.'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('copies text across bold as the words shown, without Markdown marks', async () => {
    render(<Harness markdown="Dostałem ją **bezpośrednio z Twojej** ostatniej wiadomości." />);
    select('ją', 'z Twojej');
    rightClick(screen.getByText('bezpośrednio z Twojej'));
    copyFromMenu();
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('ją bezpośrednio z Twojej'));
  });

  it('keeps the line break between two lines of a code block', async () => {
    render(<Harness markdown={'Run:\n\n```sh\nnpm install\nnpm test\n```'} />);
    select('install', 'npm test');
    rightClick(screen.getByText(/npm install/));
    copyFromMenu();
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('install\nnpm test'));
  });

  it('leaves a right-click on a link to the link menu, even inside a selection', () => {
    render(<Harness markdown="Cena 12,36 zł brutto/l. [Źródło](https://example.com/paliwo)." />);
    select('Cena', 'Źródło');
    rightClick(screen.getByRole('link', { name: 'Źródło' }));
    expect(screen.getAllByRole('menu').map((m) => m.getAttribute('aria-label'))).toEqual(['Link']);
  });

  it('leaves the default alone when nothing is selected', () => {
    render(<Harness />);
    expect(rightClick(screen.getByTestId('plain'))).toBe(true); // not prevented
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('ignores a selection outside the chat', () => {
    render(<Harness />);
    select('Text outside', 'the chat.');
    expect(rightClick(screen.getByTestId('plain'))).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('ignores a selection made only of white space', () => {
    render(<Harness markdown={'First paragraph.\n\nSecond paragraph.'} />);
    // The line break Markdown leaves between the two paragraphs.
    const walker = document.createTreeWalker(screen.getByTestId('chat'), NodeFilter.SHOW_TEXT);
    let gap: Text | null = null;
    for (let node = walker.nextNode(); node && !gap; node = walker.nextNode()) {
      if ((node as Text).data.length > 0 && (node as Text).data.trim() === '') gap = node as Text;
    }
    if (!gap) throw new Error('no white space between the paragraphs');
    const range = document.createRange();
    range.selectNodeContents(gap);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    expect(rightClick(screen.getByText('First paragraph.'))).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('leaves a right-click in a text field to the field', () => {
    render(<Harness />);
    select('Skopiuj', 'fragment.');
    expect(rightClick(screen.getByTestId('field'))).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes on Escape without touching the clipboard', () => {
    render(<Harness />);
    select('Skopiuj', 'fragment.');
    rightClick(screen.getByTestId('plain'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(writeText).not.toHaveBeenCalled();
  });

  it('says so when the clipboard refuses the text', async () => {
    writeText.mockRejectedValueOnce(new Error('Document is not focused.'));
    render(<Harness />);
    select('Skopiuj', 'fragment.');
    rightClick(screen.getByTestId('plain'));
    copyFromMenu();
    await waitFor(() =>
      expect(getToasts()).toEqual([expect.objectContaining({ tone: 'error', title: 'Couldn’t copy the selection' })]),
    );
  });
});
