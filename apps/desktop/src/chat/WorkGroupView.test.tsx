import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildRenderNodes, type LiveTurnActivity, type WorkNode } from '@moxxy/client-core';
import { asEventId, asTurnId, asSessionId, asToolCallId, type MoxxyEvent } from '@moxxy/sdk';
import { transcriptNodes } from './transcript-nodes';
import { WorkGroupView } from './WorkGroupView';
import { ToolBlock } from './blocks/ToolBlock';
import { workGroupLabel } from './useWorkGroup';

afterEach(cleanup);

const group = (over: Partial<WorkNode> = {}): WorkNode => ({
  kind: 'work',
  id: 'work:a',
  nodes: [],
  steps: 12,
  startedAtMs: 0,
  endedAtMs: 252_000,
  ...over,
});

const trail = (): ReadonlyArray<string | null> =>
  within(screen.queryByRole('list', { name: 'Done so far' }) ?? document.createElement('ul')).queryAllByRole('listitem').map((line) => line.textContent);

const working = (name: string, input: Record<string, unknown>): WorkNode => {
  const base = { sessionId: asSessionId('s'), turnId: asTurnId('t'), seq: 1, ts: 0, callId: asToolCallId('c') };
  return group({
    active: true, steps: 1, endedAtMs: null,
    nodes: [{ kind: 'block', block: {
      kind: 'tool-call', id: 'done',
      request: { ...base, id: asEventId('q'), type: 'tool_call_requested', source: 'model', name, input },
      outcome: { ...base, id: asEventId('r'), type: 'tool_result', source: 'tool', ok: true, output: 'ok' },
    } }],
  });
};

describe('workGroupLabel', () => {
  it('says how long the agent worked and in how many steps', () => {
    expect(workGroupLabel(group())).toEqual({ label: 'Worked for 4m 12s', steps: '12 steps' });
    expect(workGroupLabel(group({ endedAtMs: 9_400, steps: 1 }))).toEqual({ label: 'Worked for 9s', steps: '1 step' });
    expect(workGroupLabel(group({ endedAtMs: 3_900_000 }))).toEqual({ label: 'Worked for 1h 5m', steps: '12 steps' });
  });

  it('says only that it worked when the time is unknown or too short to say', () => {
    expect(workGroupLabel(group({ startedAtMs: null })).label).toBe('Worked');
    expect(workGroupLabel(group({ endedAtMs: 400 })).label).toBe('Worked');
  });
});

describe('WorkGroupView', () => {
  it('keeps the actual browser action through wrapper calls and streaming thoughts, and names the next action', () => {
    const events: MoxxyEvent[] = [];
    const base = () => ({
      id: asEventId(String(events.length)), seq: events.length, ts: 1000 + events.length,
      sessionId: asSessionId('web'), turnId: asTurnId('visit'),
    });
    const request = (id: string, name: string, input: Record<string, unknown>) => events.push({
      ...base(), type: 'tool_call_requested', source: 'model', callId: asToolCallId(id), name, input,
    });
    const result = (id: string) => events.push({
      ...base(), type: 'tool_result', source: 'tool', callId: asToolCallId(id), ok: true, output: 'ok',
    });
    const view = () => {
      const tools = new Map([['browser_navigate', { verb: 'Opening', noun: { one: 'page', other: 'pages' } }]]);
      const nodes = transcriptNodes(buildRenderNodes(events, [], undefined, tools), { notes: new Map(), outcomes: new Map() }, true);
      const work = nodes.at(-1);
      if (work?.kind !== 'work') throw new Error('expected live work');
      return <WorkGroupView group={work} streamingReasoning="internal streaming text">{() => null}</WorkGroupView>;
    };
    events.push({ ...base(), source: 'user', type: 'user_prompt', text: 'Read an article' });
    request('nav', 'browser_navigate', { url: 'https://name:password@keengamer.com/a?token=private' });
    const { rerender } = render(view());
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Opening keengamer.com');
    result('nav');
    request('wrapper', 'execute', { code: 'internal source' });
    events.push({ ...base(), source: 'model', type: 'reasoning_message', content: 'internal thought' });
    rerender(view());
    expect(status).toHaveTextContent('Thinking…');
    expect(trail()).toEqual(['Opened keengamer.com']);
    request('back', 'browser_history', { action: 'back' });
    rerender(view());
    expect(status).toHaveTextContent('Going back to the previous page');
    result('back');
    result('wrapper');
    rerender(view());
    expect(trail()).toEqual(['Opened keengamer.com', 'Returned to the previous page']);
    expect(document.body).not.toHaveTextContent(/password|private|internal source|internal thought/);
    // The comment sits directly above the ongoing activity.
    events.push({ ...base(), source: 'model', type: 'assistant_message', stopReason: 'tool_use', content: 'I’m checking the article title.' });
    rerender(view());
    expect(screen.getByText('I’m checking the article title.')).toBeVisible();
    request('finish', 'execute', { code: 'internal source' });
    rerender(view());
    expect(screen.getByRole('status')).not.toHaveTextContent(/internal/);
    request('inspect', 'browser_session', { action: { kind: 'html' } });
    rerender(view());
    expect(screen.getByRole('status')).toHaveTextContent('Inspecting the page');
    result('inspect');
    rerender(view());
    expect(trail()).toEqual(['Inspected the page']);
  });

  it('lists what is done above what runs now, and moves it into the opened history', () => {
    const { rerender } = render(<WorkGroupView group={working('Read', { file_path: 'src/a.ts' })}>{() => <p>All steps</p>}</WorkGroupView>);
    const list = screen.getByRole('list', { name: 'Done so far' });
    expect(within(list).getByText('Read a.ts')).toBeVisible();
    expect(list.compareDocumentPosition(screen.getByRole('button')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Only what happens now is read out as it changes.
    expect(within(list).queryByRole('status')).toBeNull();

    fireEvent.click(screen.getByRole('button'));
    expect(screen.queryByRole('list', { name: 'Done so far' })).toBeNull();
    expect(screen.getByText('All steps')).toBeVisible();
    fireEvent.click(screen.getByRole('button'));

    // Words of the answer take its place, and the finished turn keeps none of it.
    rerender(<WorkGroupView group={working('Read', { file_path: 'src/a.ts' })} writing>{() => null}</WorkGroupView>);
    expect(trail()).toEqual([]);
    rerender(<WorkGroupView group={{ ...working('Read', { file_path: 'src/a.ts' }), active: undefined }}>{() => null}</WorkGroupView>);
    expect(trail()).toEqual([]);
  });

  it('updates one disclosure through alternating thoughts, browser tools and a failed attempt', () => {
    const events: MoxxyEvent[] = [];
    const base = () => ({
      id: asEventId(String(events.length)), seq: events.length, ts: events.length * 1000,
      sessionId: asSessionId('browser'), turnId: asTurnId('lookup'),
    });
    const active = () => {
      const nodes = transcriptNodes(buildRenderNodes(events, [], undefined, new Map([
        ['browser_snapshot', { verb: 'Reading', noun: { one: 'page', other: 'pages' } }],
      ])), { notes: new Map(), outcomes: new Map() }, true);
      const group = nodes.at(-1);
      if (group?.kind !== 'work') throw new Error('missing work row');
      return <WorkGroupView key={group.id} group={group}>{() => <p>Technical history</p>}</WorkGroupView>;
    };
    events.push({ ...base(), source: 'user', type: 'user_prompt', text: 'Find the article' });
    events.push({ ...base(), source: 'model', type: 'reasoning_message', content: 'Find the tab' });
    const { rerender } = render(active());
    const header = screen.getByRole('button', { name: /Thinking/ });
    expect(header).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(header);
    events.push({ ...base(), source: 'model', type: 'tool_call_requested', callId: asToolCallId('a'), name: 'execute', input: { code: 'return browser.click()' } });
    events.push({ ...base(), source: 'tool', type: 'tool_result', callId: asToolCallId('a'), ok: false, output: 'Missing link' });
    events.push({ ...base(), source: 'model', type: 'tool_call_requested', callId: asToolCallId('b'), name: 'browser_snapshot', input: {} });
    rerender(active());
    expect(screen.getByRole('button', { name: /Reading the page.*1 failed.*3 steps/ })).toBe(header);
    expect(header).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Reading the page');
    expect(header).not.toHaveTextContent('return browser');
    expect(screen.getByText('Technical history')).toBeVisible();
  });

  it('shows the working face during a retry and exposes unsuccessful attempts only in the history', () => {
    const base = { sessionId: asSessionId('retry'), turnId: asTurnId('visit'), seq: 0, ts: 0 };
    const request = { ...base, id: asEventId('click'), callId: asToolCallId('link'), type: 'tool_call_requested' as const,
      source: 'model' as const, name: 'browser_click', input: { element: 'Article link' } };
    const failure = { ...base, id: asEventId('failed'), callId: request.callId, type: 'tool_result' as const,
      source: 'tool' as const, ok: false, output: 'Link moved' };
    const attempt = { kind: 'tool-call' as const, id: 'click', request, outcome: failure };
    const retry = { ...attempt, id: 'retry', request: { ...request, callId: asToolCallId('retry') }, outcome: null };
    const view = (work: WorkNode) => <WorkGroupView group={work}>
      {() => work.nodes.map(node => {
        if (node.kind !== 'block' || node.block.kind !== 'tool-call') return null;
        const call = node.block;
        return <ToolBlock key={call.id} name={call.request.name} input={call.request.input} outcome={call.outcome} />;
      })}
    </WorkGroupView>;
    const first = group({ active: true, steps: 1, nodes: [{ kind: 'block', block: attempt }] });
    const { rerender } = render(view(first));
    const header = screen.getByRole('button', { expanded: false });
    expect(header).not.toHaveTextContent(/fail|steps?|calls?|clicked/i);
    const face = header.querySelector('img[src$="moxxy-mark-eyeless.png"]');
    expect(face).toBeVisible();
    expect(face?.closest('[aria-hidden="true"]')).not.toBeNull();
    rerender(view({ ...first, nodes: [...first.nodes, { kind: 'block', block: retry }], steps: 2 }));
    expect(header).toHaveTextContent('Clicking “Article link”');
    expect(header.querySelector('img')).toBe(face);
    fireEvent.click(header);
    expect(screen.getByRole('button', { name: /browser.click.*failed/i })).toBeVisible();
    fireEvent.click(header);
    const success = { ...retry, outcome: { ...failure, callId: retry.request.callId, ok: true, output: 'Article opened' } };
    rerender(view(group({ steps: 2, nodes: [...first.nodes, { kind: 'block', block: success }] })));
    expect(header).not.toHaveTextContent(/fail|steps?|calls?/i);
    expect(header.querySelector('img')).toBeNull();
    fireEvent.click(header);
    expect(header).toHaveTextContent('1 failed');
    expect(header).toHaveTextContent('2 steps');
    const failed = screen.getByRole('button', { name: /browser.click.*failed/i });
    fireEvent.click(failed);
    expect(screen.getByText('Link moved')).toBeVisible();
    const succeeded = screen.getByRole('button', { name: /Ran browser_click/i });
    fireEvent.click(succeeded);
    expect(screen.getByText('Article opened')).toBeVisible();
  });

  it('shows the work folded, and all of it when opened', () => {
    render(
      <WorkGroupView group={group()}>
        {() => <p>Found it in server.ts.</p>}
      </WorkGroupView>,
    );
    const header = screen.getByRole('button', { name: /Worked for 4m 12s/ });
    expect(header).toHaveAttribute('aria-expanded', 'false');
    expect(header).not.toHaveTextContent('12 steps');
    expect(screen.queryByText('Found it in server.ts.')).toBeNull();

    fireEvent.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Found it in server.ts.')).toBeInTheDocument();

    fireEvent.click(header);
    expect(screen.queryByText('Found it in server.ts.')).toBeNull();
  });
});

it('crossfades a changed caption while keeping the working mark, button and accessible status stable', () => {
  const view = (streamingReasoning: string) => <WorkGroupView group={group({ active: true, steps: 0 })} streamingReasoning={streamingReasoning}>{() => null}</WorkGroupView>;
  const { rerender } = render(view(''));
  const status = screen.getByRole('status');
  const header = screen.getByRole('button');
  const initial = status.textContent;
  rerender(view('new thought'));
  expect(screen.getByRole('button')).toBe(header);
  expect(screen.getByRole('status')).toBe(status);
  expect(status).toHaveTextContent(/^Thinking…$/);
  expect(header.querySelector('.work-caption__previous')).toHaveAttribute('aria-hidden', 'true');
  expect(header.querySelector('.work-caption__previous')).toHaveTextContent(initial ?? '');
  const caption = status.firstElementChild;
  rerender(view('new thought with more tokens'));
  expect(status.firstElementChild).toBe(caption);
});

describe('WorkGroupView live wait, silence, recovery, and disconnect states', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows live thinking progress with elapsed time, surfaces true silence, auto-recovers on next event, and clears on finish', () => {
    vi.useFakeTimers();
    const t0 = 1_700_000_000_000;
    vi.setSystemTime(t0);

    const activeWork = group({ active: true, awaitingFirstWords: true, steps: 0, startedAtMs: t0, endedAtMs: null });
    const renderLive = (
      work: WorkNode,
      liveActivity: LiveTurnActivity | null,
      opts: { waitingForApproval?: boolean; connectionPhase?: 'connected' | 'reconnecting' | 'failed' } = {},
    ) => (
      <WorkGroupView
        group={work}
        liveActivity={liveActivity}
        waitingForApproval={opts.waitingForApproval}
        connectionPhase={opts.connectionPhase}
      >
        {() => null}
      </WorkGroupView>
    );

    const { rerender } = render(
      renderLive(activeWork, {
        turnId: 't1',
        phase: 'thinking',
        toolName: null,
        detail: null,
        startedAtMs: t0,
        lastActivityAtMs: t0,
      }),
    );

    expect(screen.getByRole('status')).toHaveTextContent('Thinking…');

    // Heartbeats keep arriving over 84 seconds → elapsed time ticks, NO silence notice.
    act(() => {
      vi.advanceTimersByTime(84_000);
    });
    rerender(
      renderLive(activeWork, {
        turnId: 't1',
        phase: 'thinking',
        toolName: null,
        detail: null,
        startedAtMs: t0,
        lastActivityAtMs: t0 + 83_000,
      }),
    );
    expect(screen.getByRole('button')).toHaveTextContent('1m 24s');
    expect(screen.getByRole('button')).not.toHaveTextContent(/No update/);

    // Now true stream silence for 3 full minutes → shows calm silence message without failing.
    act(() => {
      vi.advanceTimersByTime(181_000);
    });
    expect(screen.getByRole('button')).toHaveTextContent('No update for 3m');

    // A new signal arrives (preparing Write) → silence clears automatically.
    const nowAfterSilence = Date.now();
    rerender(
      renderLive(activeWork, {
        turnId: 't1',
        phase: 'preparing_tool',
        toolName: 'Write',
        detail: null,
        startedAtMs: t0,
        lastActivityAtMs: nowAfterSilence,
      }),
    );
    expect(screen.getByRole('status')).toHaveTextContent('Drafting a file…');
    expect(screen.getByRole('button')).not.toHaveTextContent(/No update/);

    // Waiting for the person is distinguished from waiting on model.
    rerender(
      renderLive(
        activeWork,
        { turnId: 't1', phase: 'thinking', toolName: null, detail: null, startedAtMs: t0, lastActivityAtMs: nowAfterSilence },
        { waitingForApproval: true },
      ),
    );
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for your answer…');

    // Actual disconnect is distinguished from waiting on model.
    rerender(
      renderLive(
        activeWork,
        { turnId: 't1', phase: 'thinking', toolName: null, detail: null, startedAtMs: t0, lastActivityAtMs: nowAfterSilence },
        { connectionPhase: 'reconnecting' },
      ),
    );
    expect(screen.getByRole('status')).toHaveTextContent('Reconnecting…');
    rerender(
      renderLive(
        activeWork,
        { turnId: 't1', phase: 'thinking', toolName: null, detail: null, startedAtMs: t0, lastActivityAtMs: nowAfterSilence },
        { connectionPhase: 'failed' },
      ),
    );
    expect(screen.getByRole('status')).toHaveTextContent('Connection lost');

    // Turn finishes → work indicator and live meta vanish, replaced by collapsed duration.
    rerender(
      renderLive(group({ active: undefined, steps: 2, startedAtMs: t0, endedAtMs: t0 + 266_000 }), null, {
        connectionPhase: 'connected',
      }),
    );
    const settled = screen.getByRole('button');
    expect(settled).toHaveTextContent('Worked for 4m 26s');
    expect(settled).not.toHaveTextContent(/No update|Thinking|Connection lost/);
    expect(settled.querySelector('img')).toBeNull();
  });

  it('counts from the start of the work, not from when this window began to watch it', () => {
    vi.useFakeTimers();
    const now = 1_700_000_000_000;
    vi.setSystemTime(now);

    render(
      <WorkGroupView
        group={group({ active: true, steps: 0, startedAtMs: now - 240_000, endedAtMs: null })}
        liveActivity={{ turnId: 't1', phase: 'connecting', toolName: null, detail: null, startedAtMs: now, lastActivityAtMs: now }}
      >
        {() => null}
      </WorkGroupView>,
    );

    expect(screen.getByRole('button')).toHaveTextContent('4m');
  });

  it('keeps the clock on a command that runs for minutes without a word', () => {
    vi.useFakeTimers();
    const now = 1_700_000_000_000;
    vi.setSystemTime(now);
    const running = group({
      active: true, steps: 1, startedAtMs: now - 185_000, endedAtMs: null,
      nodes: [{
        kind: 'block',
        block: {
          kind: 'tool-call', id: 'tc', outcome: null,
          request: {
            id: asEventId('r'), seq: 1, ts: now - 185_000, sessionId: asSessionId('s'), turnId: asTurnId('t1'),
            type: 'tool_call_requested', source: 'model', callId: asToolCallId('c'), name: 'Bash', input: { command: 'pnpm test' },
          },
        },
      }],
    });

    render(
      <WorkGroupView
        group={running}
        liveActivity={{ turnId: 't1', phase: null, toolName: null, detail: null, startedAtMs: now - 185_000, lastActivityAtMs: now - 185_000 }}
      >
        {() => null}
      </WorkGroupView>,
    );

    expect(screen.getByRole('button')).toHaveTextContent('3m 5s');
    expect(screen.getByRole('button')).not.toHaveTextContent(/No update/);
  });
});
