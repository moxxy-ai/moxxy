import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { withTranscriptLayout } from './transcript-test-layout';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveTurnActivity } from '@moxxy/client-core';
import { asEventId, asSessionId, asToolCallId, asTurnId, type MoxxyEvent } from '@moxxy/sdk';
import { Transcript } from './Transcript';

afterEach(cleanup);
withTranscriptLayout();

const sessionId = asSessionId('read-session');
const turnId = asTurnId('read-turn');
const stamp = (seq: number) => ({ id: asEventId(String(seq)), seq, ts: seq * 1000, sessionId, turnId });
const first = asToolCallId('first');
const retry = asToolCallId('retry');
const work: MoxxyEvent[] = [
  { ...stamp(1), type: 'user_prompt', source: 'user', text: 'Read the report.' },
  { ...stamp(2), type: 'tool_call_requested', source: 'model', callId: first, name: 'Read', input: { file_path: 'missing.txt' } },
  { ...stamp(3), type: 'tool_result', source: 'tool', callId: first, ok: false, output: 'File not found' },
  { ...stamp(4), type: 'tool_call_requested', source: 'model', callId: retry, name: 'Read', input: { file_path: 'report.txt' } },
  { ...stamp(5), type: 'tool_result', source: 'tool', callId: retry, ok: true, output: 'Report contents' },
];
const answer: MoxxyEvent = { ...stamp(6), type: 'assistant_message', source: 'model', content: 'The report is ready.', stopReason: 'end_turn' };
const compactTools = new Map([['Read', { verb: 'Reading', noun: { one: 'file', other: 'files' } }]]);

function transcript(events: MoxxyEvent[], sending: boolean) {
  return <Transcript events={events} sending={sending} extensions={[]} streamingText="" compactTools={compactTools} />;
}

describe('the last tool group in a turn', () => {
  it('keeps the open retry details and keyboard focus when the answer arrives', async () => {
    const { rerender } = render(transcript(work, true));
    const history = await screen.findByTestId('block-work-group');
    const header = await within(history).findByRole('button');
    fireEvent.click(header);
    fireEvent.click(within(screen.getByTestId('block-live-tools')).getByRole('button'));
    const failed = screen.getByRole('button', { name: /missing.txt.*failed/ });
    fireEvent.click(failed);
    failed.focus();
    expect(screen.getByText('File not found')).toBeVisible();

    rerender(transcript([...work, answer], true));
    expect(await screen.findByText('The report is ready.')).toBeVisible();
    rerender(transcript([...work, answer], false));
    expect(header).toBeInTheDocument();
    expect(header).toHaveAttribute('aria-expanded', 'true');
    expect(failed).toHaveFocus();
    expect(screen.getByText('File not found')).toBeVisible();
    fireEvent.click(header);
    expect(screen.queryByText('File not found')).toBeNull();
  });

  it('keeps the expanded history row mounted when an older page reveals its prompt', async () => {
    const history = (events: MoxxyEvent[]) => <Transcript events={events} hasOlder streamingText="" extensions={[]} />;
    const { rerender } = render(history([...work.slice(3), answer]));
    const header = await within(await screen.findByTestId('block-work-group')).findByRole('button');
    fireEvent.click(header);
    header.focus();
    rerender(history([...work, answer]));
    expect(await screen.findByText('Read the report.')).toBeVisible();
    expect(header).toHaveFocus();
    expect(header).toHaveAttribute('aria-expanded', 'true');
  });

  it('preserves the open live disclosure while paging in its earlier tool calls', async () => {
    const live = (events: MoxxyEvent[]) => <Transcript events={events} sending hasOlder streamingText="" extensions={[]} />;
    const { rerender } = render(live(work.slice(3)));
    const header = await within(await screen.findByTestId('block-work-group')).findByRole('button');
    fireEvent.click(header);
    header.focus();
    rerender(live(work));
    expect(header).toHaveFocus();
    expect(header).toHaveAttribute('aria-expanded', 'true');
  });

  it('leaves a group closed by the user compact and available to reopen', async () => {
    const { rerender } = render(transcript(work, true));
    const history = await screen.findByTestId('block-work-group');
    const header = await within(history).findByRole('button');
    fireEvent.click(header);
    fireEvent.click(header);
    rerender(transcript([...work, answer], false));
    const summary = await screen.findByRole('button', { name: 'Read 1 file' });
    expect(summary).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(summary);
    expect(screen.getByRole('button', { name: /missing.txt.*failed/ })).toBeVisible();
  });
});

describe('live turn commentary and activity', () => {
  const comment: MoxxyEvent = { ...stamp(7), type: 'assistant_message', source: 'model', stopReason: 'tool_use', content: 'I’ll check the report.' };
  const second: MoxxyEvent = { ...comment, ...stamp(8), content: 'I found another source.' };
  const prompt = work.slice(0, 1);

  it('replaces the temporary intro with real words and retains one focused disclosure across comments and tools', async () => {
    const { rerender } = render(transcript(prompt, true));
    const intro = await screen.findByText('I’m working on your request.');
    const activity = await screen.findByTestId('block-work-group');
    const header = within(activity).getByRole('button');
    expect(intro.compareDocumentPosition(header) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    rerender(<Transcript events={prompt} extensions={[]} sending streamingCommentary streamingText="I’ll check" />);
    expect(screen.queryByText('I’m working on your request.')).toBeNull();
    expect(screen.getByText('I’ll check').compareDocumentPosition(header) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(header).getByRole('status')).toHaveTextContent('Writing…');

    rerender(transcript([...prompt, comment], true));
    expect(await screen.findByText(comment.content)).toBeVisible();
    expect(within(header).getByRole('status')).toHaveTextContent('Working out the next step…');
    expect(screen.queryByRole('status', { name: 'Moxxy is thinking' })).toBeNull();
    expect(within(activity).getByRole('button')).toBe(header);
    rerender(transcript([...prompt, comment, ...work.slice(1)], true));
    fireEvent.click(header);
    header.focus();
    rerender(transcript([...prompt, comment, ...work.slice(1), second], true));
    expect(header).toHaveFocus();
    expect(header).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByTestId('block-work-group')).toHaveLength(1);
    expect(screen.getByText(second.content).compareDocumentPosition(header) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(activity).getByTestId('block-live-tools')).toBeVisible();
  });

  it('uses the assistant message bubble from the intro through the first tool, with activity outside it', async () => {
    const { rerender } = render(transcript(prompt, true));
    const checkBubble = async (text: string) => {
      const words = await screen.findByText(text);
      const bubble = words.closest('.bubble--agent');
      expect(bubble).toHaveClass('bubble');
      expect(bubble).not.toContainElement(screen.getByTestId('block-work-group'));
    };

    await checkBubble('I’m working on your request.');
    rerender(<Transcript events={prompt} sending extensions={[]} streamingCommentary streamingText="I’ll check" />);
    await checkBubble('I’ll check');
    rerender(transcript([...prompt, comment, ...work.slice(1)], true));
    await checkBubble(comment.content);
    const commentEntry = screen.getByText(comment.content).closest('[data-role="agent"]');
    expect(commentEntry?.querySelector('button[aria-label="Copy"]')).toBeInTheDocument();
    rerender(transcript([...prompt, comment, ...work.slice(1), answer], false));
    await checkBubble(answer.content);
    expect(screen.queryByText(comment.content)).toBeNull();
  });

  it('can read the previous comment in the open history even before the next comment has finished streaming', async () => {
    const events = [...prompt, comment, ...work.slice(1)];
    render(<Transcript events={events} extensions={[]} sending streamingCommentary streamingText="Comparing sources" />);
    const activity = await screen.findByTestId('block-work-group');
    expect(screen.queryByText(comment.content)).toBeNull();
    fireEvent.click(within(activity).getByRole('button'));
    expect(within(activity).getByText(comment.content)).toBeVisible();
    expect(screen.getByText('Comparing sources')).toBeVisible();
  });

  it('hands the progress bubble over on the first visible answer and preserves the table and work history', async () => {
    const events = [...prompt, comment, ...work.slice(1), second];
    const table = '| Vehicle | Place |\n| --- | --- |\n| Helicopter | Harbour |';
    const view = (text: string) => <Transcript events={events} sending extensions={[]} streamingText={text} />;
    const { rerender } = render(view(''));
    const latest = await screen.findByText(second.content);
    const history = screen.getByTestId('block-work-group');
    const header = within(history).getByRole('button');
    for (const prefix of [' \n', '| ', '## ', '**']) {
      rerender(view(prefix));
      expect(screen.getByText(second.content)).toBe(latest);
      expect(document.querySelector('.tr[data-kind="agent"]')).toBeNull();
    }

    rerender(view('Versions'));
    expect(screen.getByText('Versions')).toBeVisible();
    expect(screen.queryByText(second.content)).toBeNull();
    fireEvent.click(header);
    header.focus();
    expect(within(history).getByText(comment.content)).toBeVisible();
    expect(within(history).getByText(second.content)).toBeVisible();
    rerender(view(table));
    const cell = await screen.findByRole('cell', { name: 'Harbour' });
    expect(header.compareDocumentPosition(cell) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    rerender(transcript([...events, { ...answer, content: table }], false));
    expect(header).toHaveFocus();
    expect(screen.getByRole('cell', { name: 'Harbour' })).toBe(cell);
    expect(within(history).getByText(second.content)).toBeVisible();
    fireEvent.click(header);
    expect(screen.queryByText(second.content)).toBeNull();
  });

  it('shows a completed answer even when it consists of a single Markdown symbol', async () => {
    render(transcript([...prompt, comment, { ...answer, content: '|' }], false));
    expect(await screen.findByText('|')).toBeVisible();
    expect(screen.queryByText(comment.content)).toBeNull();
  });

  it('shows an intro with tool-first agents and removes it on a direct reply or stop', async () => {
    const { rerender } = render(transcript(work, true));
    expect(await screen.findByText('I’m working on your request.')).toBeVisible();
    expect(screen.getByTestId('block-work-group')).toBeVisible();
    rerender(transcript([...work, answer], false));
    expect(screen.queryByText('I’m working on your request.')).toBeNull();
    expect(screen.getByText('The report is ready.')).toBeVisible();
    rerender(transcript(prompt, false));
    expect(screen.queryByText('I’m working on your request.')).toBeNull();
  });
});

describe('an answer whose words stop coming', () => {
  const t0 = 1_700_000_000_000;
  const prompt: MoxxyEvent[] = [{ ...stamp(1), ts: t0, type: 'user_prompt', source: 'user', text: 'Write a story.' }];
  const live = (over: Partial<LiveTurnActivity> = {}): LiveTurnActivity =>
    ({ turnId: 'read-turn', phase: 'writing', toolName: null, detail: null, startedAtMs: t0, lastActivityAtMs: Date.now(), ...over });
  const view = (text: string, liveActivity: LiveTurnActivity, events = prompt) =>
    <Transcript events={events} sending extensions={[]} streamingText={text} liveActivity={liveActivity} />;
  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
  const rowUnder = (text: string): HTMLElement => {
    const row = screen.getByTestId('block-work-group');
    expect(screen.getByText(text).compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    return row;
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'], now: t0 });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('gets the live row under it, then the silence notice, until words come again', () => {
    const { rerender } = render(view('The council wanted', live()));
    wait(3_000);
    rerender(view('The council wanted the t', live()));
    wait(4_000);
    expect(screen.queryByTestId('block-work-group')).toBeNull();

    wait(1_500);
    expect(within(rowUnder('The council wanted the t')).getByRole('status')).toHaveTextContent('Waiting for model…');
    expect(rowUnder('The council wanted the t')).toHaveTextContent('8s');
    wait(60_000);
    expect(rowUnder('The council wanted the t')).toHaveTextContent('No update for 1m');

    rerender(view('The council wanted the tower gone.', live()));
    expect(screen.getByText('The council wanted the tower gone.')).toBeVisible();
    expect(screen.queryByTestId('block-work-group')).toBeNull();
  });

  it.each([
    [{ phase: 'preparing_tool', toolName: 'Write' }, 'Drafting a file…'],
    [{ phase: 'reconnecting' }, 'No connection to the model. Retrying…'],
  ] as const)('says at once what the agent does instead: %j', (over, caption) => {
    const { rerender } = render(view('I’ll write the file.', live()));
    expect(screen.queryByTestId('block-work-group')).toBeNull();

    rerender(view('I’ll write the file.', live(over)));

    expect(within(rowUnder('I’ll write the file.')).getByRole('status')).toHaveTextContent(caption);
  });

  it('keeps one row after earlier steps, moved under the words', () => {
    const { rerender } = render(view('Now the second file.', live(), work));
    const header = within(screen.getByTestId('block-work-group')).getByRole('button');

    rerender(view('Now the second file.', live({ phase: 'preparing_tool', toolName: 'Write' }), work));

    expect(screen.getAllByTestId('block-work-group')).toHaveLength(1);
    expect(within(rowUnder('Now the second file.')).getByRole('button')).toBe(header);
    expect(within(header).getByRole('status')).toHaveTextContent('Drafting a file…');
  });

  it('shows no row for an answer still being written as a reloaded window opens', () => {
    render(view('The council wanted', live({ phase: 'connecting' })));
    expect(screen.queryByTestId('block-work-group')).toBeNull();
  });
});

it('keeps a plan card mounted when history reveals an earlier update of the same plan', async () => {
  function update(seq: number, text: string): MoxxyEvent[] {
    const callId = asToolCallId(String(seq));
    return [
      { ...stamp(seq), type: 'tool_call_requested', source: 'model', callId, name: 'update_plan', input: {} },
      { ...stamp(seq + 1), type: 'tool_result', source: 'tool', callId, ok: true,
        output: { forModel: text, display: { kind: 'step-list', steps: [{ text, status: 'completed' }] } } },
    ];
  }
  const tail = [...update(20, 'Review complete'), { ...answer, ...stamp(25) }];
  const { rerender } = render(transcript(tail, false));
  const row = (await screen.findByText('Review complete')).closest('.transcript__item');
  expect(row).toBeTruthy();
  rerender(transcript([...work, ...update(10, 'Review started'), ...tail], false));
  expect((await screen.findByText('Review complete')).closest('.transcript__item')).toBe(row);
});
