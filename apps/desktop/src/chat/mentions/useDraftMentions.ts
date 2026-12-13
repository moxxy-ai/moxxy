import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { MentionedChat, SkillInfo } from '@moxxy/sdk';
import { promptParts } from './prompt-mentions';

/** A wrapped or partially selected token needs to show the exact characters under the caret. */
function fitLabels(field: HTMLTextAreaElement, mirror: HTMLElement): void {
  const { selectionStart, selectionEnd } = field;
  const changes = new Map<HTMLElement, boolean>();
  for (const label of mirror.querySelectorAll<HTMLElement>('[data-label]')) {
    const mark = label.parentElement;
    if (!mark) continue;
    const start = Number(mark.dataset.start);
    const end = start + (mark.textContent?.length ?? 0);
    const editing = selectionStart < end && selectionEnd > start;
    const fits = mark.getClientRects().length === 1 && label.scrollWidth <= label.clientWidth;
    changes.set(mark, fits && !editing);
  }
  for (const [mark, show] of changes) mark.toggleAttribute('data-labelled', show);
}

/** Leave typing, selection, clipboard and IME to the native textarea. */
export function useDraftMentions(
  input: RefObject<HTMLTextAreaElement>,
  text: string,
  chats: readonly MentionedChat[],
  skills?: readonly SkillInfo[],
) {
  const layer = useRef<HTMLDivElement>(null);
  const [composing, setComposing] = useState(false);
  const parts = useMemo(() => promptParts(text, chats, skills ?? []), [text, chats, skills]);
  const active = !composing && parts.some((part) => typeof part !== 'string');
  useLayoutEffect(() => {
    if (input.current && layer.current) fitLabels(input.current, layer.current);
  }, [input, parts]);
  useLayoutEffect(() => {
    const field = input.current;
    const mirror = layer.current;
    if (!field || !mirror) return;
    const scroll = () => { mirror.scrollTop = field.scrollTop; };
    const select = () => fitLabels(field, mirror);
    const sync = () => {
      mirror.style.width = `${field.clientWidth}px`;
      scroll();
      select();
    };
    sync();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync);
    observer?.observe(field);
    field.addEventListener('scroll', scroll);
    field.addEventListener('selectionchange', select);
    return () => {
      observer?.disconnect();
      field.removeEventListener('scroll', scroll);
      field.removeEventListener('selectionchange', select);
    };
  }, [input, active]);
  return { layer, parts, active, setComposing };
}
