import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { MoxxyEvent } from '@moxxy/sdk';
import { Transcript } from './Transcript';
import { withTranscriptLayout } from './transcript-test-layout';

withTranscriptLayout();

function userPrompt(id: string, text: string): MoxxyEvent {
  return {
    type: 'user_prompt',
    text,
    id,
    seq: 1,
    ts: 1,
    sessionId: 's1',
    turnId: 't1',
    source: 'user',
  } as unknown as MoxxyEvent;
}

function assistantMessage(id: string, content: string): MoxxyEvent {
  return {
    type: 'assistant_message',
    content,
    stopReason: 'end_turn',
    id,
    seq: 1,
    ts: 1,
    sessionId: 's1',
    turnId: 't1',
    source: 'assistant',
  } as unknown as MoxxyEvent;
}

function toolRequest(id: string, callId: string): MoxxyEvent {
  return {
    type: 'tool_call_requested',
    callId,
    name: 'Bash',
    input: { command: 'pwd' },
    id,
    seq: 1,
    ts: 1,
    sessionId: 's1',
    turnId: 't1',
    source: 'model',
  } as unknown as MoxxyEvent;
}

const history = Array.from({ length: 40 }, (_, i) => userPrompt('p' + i, 'message ' + i));
function view(events: MoxxyEvent[], extra: Partial<React.ComponentProps<typeof Transcript>> = {}) {
  return <Transcript events={events} extensions={[]} streamingText="" workspaceId="chat" {...extra} />;
}
const distanceToEnd = (el: HTMLElement) => el.scrollHeight - el.clientHeight - el.scrollTop;

describe('transcript navigation', () => {
  it('starts at the end, pauses while reading, and follows again on click or send', async () => {
    const { rerender } = render(view(history));
    const el = screen.getByTestId('transcript');
    await waitFor(() => expect(distanceToEnd(el)).toBeLessThan(2));
    el.scrollTop = 450;
    fireEvent.scroll(el);
    rerender(view([...history, assistantMessage('reply', 'New output')]));
    expect(distanceToEnd(el)).toBeGreaterThan(100);
    expect(screen.getByTestId('scroll-to-bottom-unread')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Scroll to latest' }));
    await waitFor(() => expect(distanceToEnd(el)).toBeLessThan(2));
    el.scrollTop = 450;
    fireEvent.scroll(el);
    rerender(view([...history, userPrompt('sent', 'New question')]));
    await waitFor(() => expect(distanceToEnd(el)).toBeLessThan(2));
  });

  it('keeps reading when the agent starts its own turn', async () => {
    const { rerender } = render(view(history));
    const el = screen.getByTestId('transcript');
    await waitFor(() => expect(distanceToEnd(el)).toBeLessThan(2));
    el.scrollTop = 450;
    fireEvent.scroll(el);
    rerender(view([...history, { ...userPrompt('scheduled', 'Scheduled'), origin: { kind: 'agent', name: 'Daily' } } as MoxxyEvent]));
    expect(distanceToEnd(el)).toBeGreaterThan(100);
  });

  it('asks again near the start when an older page adds only steps to the same work row', async () => {
    let reads = 0;
    const extra = { hasOlder: true, onReachedTop: () => { reads++; } };
    const steps = [toolRequest('t1', 'call1'), toolRequest('t2', 'call2'), ...history];
    const { rerender } = render(view(steps, extra));
    const el = screen.getByTestId('transcript');
    await waitFor(() => expect(distanceToEnd(el)).toBeLessThan(2));
    const prior = reads;
    el.scrollTop = 300;
    fireEvent.scroll(el);
    await waitFor(() => expect(reads).toBeGreaterThan(prior));
    const near = reads;
    rerender(view([toolRequest('t0', 'call0'), ...steps], extra));
    await waitFor(() => expect(reads).toBeGreaterThan(near));
  });

  it('uses a permanent status area above the scroller for slow pages', async () => {
    const { rerender } = render(view(history));
    const scroller = screen.getByTestId('transcript');
    const slot = scroller.previousElementSibling;
    expect(slot).not.toBeNull();
    fireEvent.wheel(scroller, { deltaY: -500 });
    scroller.scrollTop = 200;
    fireEvent.scroll(scroller);
    rerender(view(history, { hasOlder: true, loadingOlder: true }));
    expect(slot).toContainElement(await screen.findByRole('status'));
    rerender(view(history, { hasOlder: false, loadingOlder: false }));
    expect(scroller.previousElementSibling).toBe(slot);
    expect(slot).toBeEmptyDOMElement();
  });

  it('marks new streamed text as unread, and leaves prepended history read', async () => {
    const { rerender } = render(view(history));
    const el = screen.getByTestId('transcript');
    await waitFor(() => expect(distanceToEnd(el)).toBeLessThan(2));
    el.scrollTop = 950;
    fireEvent.scroll(el);
    const older = [userPrompt('old', 'Old prompt'), ...history];
    rerender(view(older));
    expect(screen.queryByTestId('scroll-to-bottom-unread')).toBeNull();
    rerender(view(older, { sending: true, streamingText: 'An answer is arriving' }));
    expect(await screen.findByTestId('scroll-to-bottom-unread')).toBeVisible();
  });

  it('starts fetching when a short initial window first reports older history', async () => {
    let reads = 0;
    const fetch = () => { reads++; };
    const list = history.slice(0, 1);
    const { rerender } = render(view(list, { hasOlder: false, onReachedTop: fetch }));
    expect(reads).toBe(0);
    rerender(view(list, { hasOlder: true, onReachedTop: fetch }));
    await waitFor(() => expect(reads).toBe(1));
  });

  it('continues past a history page that advances the cursor without adding any visible events', async () => {
    let reads = 0;
    const extra = { hasOlder: true, onReachedTop: () => { reads++; }, oldestCursor: 800 };
    const { rerender } = render(view(history, extra));
    const el = screen.getByTestId('transcript');
    await waitFor(() => expect(distanceToEnd(el)).toBeLessThan(2));
    el.scrollTop = 300;
    fireEvent.scroll(el);
    const previous = reads;
    rerender(view(history, { ...extra, oldestCursor: 350 }));
    await waitFor(() => expect(reads).toBeGreaterThan(previous));
  });

  it('does not jump to the end when paging reveals a prompt alongside a live reply', async () => {
    const answers: MoxxyEvent[] = history.map((event) => ({ ...event, type: 'error', kind: 'fatal', source: 'system', message: 'Earlier error ' + event.id }));
    const { rerender } = render(view(answers));
    const el = screen.getByTestId('transcript');
    await waitFor(() => expect(distanceToEnd(el)).toBeLessThan(2));
    el.scrollTop = 1200;
    fireEvent.scroll(el);
    const bottomGap = distanceToEnd(el);
    rerender(view([userPrompt('old', 'Earlier question'), ...answers, assistantMessage('more', 'More output')]));
    await waitFor(() => expect(distanceToEnd(el)).toBeGreaterThan(bottomGap - 120));
  });

  it('resets the viewport when switching sessions', async () => {
    const { rerender } = render(view(history));
    const el = screen.getByTestId('transcript');
    el.scrollTop = 10;
    fireEvent.scroll(el);
    rerender(view(history, { workspaceId: 'other' }));
    const next = screen.getByTestId('transcript');
    expect(next).not.toBe(el);
    await waitFor(() => expect(distanceToEnd(next)).toBeLessThan(2));
  });
});

describe('copying a selection from the transcript', () => {
  it('opens the Copy menu on a right-click in a selected answer and copies that fragment', async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(view([userPrompt('q', 'Pytanie'), assistantMessage('a', 'Początek. Skopiuj tylko ten fragment. Koniec.')]));
    const answer = await screen.findByText('Początek. Skopiuj tylko ten fragment. Koniec.');
    const text = answer.firstChild as Text;
    const range = document.createRange();
    range.setStart(text, text.data.indexOf('Skopiuj'));
    range.setEnd(text, text.data.indexOf(' Koniec'));
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);

    fireEvent.contextMenu(answer, { clientX: 120, clientY: 160 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Skopiuj tylko ten fragment.'));
    window.getSelection()?.removeAllRanges();
  });
});
