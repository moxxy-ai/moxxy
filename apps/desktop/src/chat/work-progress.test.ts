import { describe, expect, it } from 'vitest';
import type { LiveTurnActivity, WorkNode } from '@moxxy/client-core';
import { asEventId, asSessionId, asToolCallId, asTurnId } from '@moxxy/sdk';
import { formatLiveWorkMeta, SILENCE_NOTICE_MS, workProgress } from './work-progress';

const baseGroup = (over: Partial<WorkNode> = {}): WorkNode => ({
  kind: 'work',
  id: 'work:1',
  active: true,
  awaitingFirstWords: true,
  nodes: [],
  steps: 0,
  startedAtMs: 1_000,
  endedAtMs: null,
  ...over,
});

const step = { sessionId: asSessionId('s'), turnId: asTurnId('t1'), seq: 1, ts: 10_000 };

const call = (name: string, input: Record<string, unknown>, done: boolean, over: { id?: string; ok?: boolean } = {}): WorkNode['nodes'][number] => ({
  kind: 'block',
  block: {
    kind: 'tool-call',
    id: over.id ?? 'tc1',
    request: { ...step, id: asEventId('r1'), type: 'tool_call_requested', source: 'model', callId: asToolCallId('c1'), name, input },
    outcome: done ? { ...step, id: asEventId('o1'), type: 'tool_result', source: 'tool', callId: asToolCallId('c1'), ok: over.ok ?? true, output: 'ok' } : null,
  },
});

const read = (id: string, file: string): WorkNode['nodes'][number] => call('Read', { file_path: file }, true, { id });

const said = (id: string, content: string): WorkNode['nodes'][number] => ({
  kind: 'block',
  block: { kind: 'event', id, event: { ...step, id: asEventId(id), type: 'assistant_message', source: 'model', content, stopReason: 'tool_use' } },
});

const thought = (id: string): WorkNode['nodes'][number] => ({
  kind: 'block',
  block: { kind: 'event', id, event: { ...step, id: asEventId(id), type: 'reasoning_message', source: 'model', content: 'private thought' } },
});

const helper = (completedAtMs: number | null, id = 'sa1', label = 'Check the links'): WorkNode['nodes'][number] => ({
  kind: 'block',
  block: {
    kind: 'subagent', id, childSessionId: 'child', label, agentType: 'default', startedAtMs: 10_000, completedAtMs,
    toolCallCount: 0, tokensUsed: null, toolCalls: [], stopReason: null, finalPreview: null, error: null,
  },
});

const live = (over: Partial<LiveTurnActivity> = {}): LiveTurnActivity => ({
  turnId: 't1',
  phase: 'connecting',
  toolName: null,
  detail: null,
  startedAtMs: 10_000,
  lastActivityAtMs: 10_000,
  ...over,
});

describe('workProgress', () => {
  it('distinguishes waiting for model, thinking, tool preparation, searching, writing, approval, and connection loss', () => {
    const g = baseGroup();

    expect(workProgress(g, false, false, { liveActivity: live({ phase: 'connecting' }) }).label).toBe('Waiting for model…');
    expect(workProgress(g, false, false, { liveActivity: live({ phase: 'thinking' }) }).label).toBe('Thinking…');
    expect(workProgress(g, false, false, { liveActivity: live({ phase: 'preparing_tool', toolName: 'Write' }) }).label).toBe('Drafting a file…');
    expect(workProgress(g, false, false, { liveActivity: live({ phase: 'preparing_tool', toolName: 'Bash' }) }).label).toBe('Preparing a command…');
    expect(workProgress(g, false, false, { liveActivity: live({ phase: 'searching' }) }).label).toBe('Searching the web…');
    expect(workProgress(g, false, false, { liveActivity: live({ phase: 'writing' }) }).label).toBe('Writing…');
    expect(workProgress(g, false, false, { liveActivity: live({ phase: 'thinking' }), waitingForApproval: true }).label).toBe('Waiting for your answer…');
    expect(workProgress(g, false, false, { liveActivity: live({ phase: 'thinking' }), connectionPhase: 'reconnecting' }).label).toBe('Reconnecting…');
    expect(workProgress(g, false, false, { liveActivity: live({ phase: 'thinking' }), connectionPhase: 'failed' }).label).toBe('Connection lost');
  });

  it('says what happens now, with the finished step in the trail above it', () => {
    const g = baseGroup({ awaitingFirstWords: undefined, steps: 1, nodes: [call('Write', { file_path: 'parser.ts' }, true)] });
    const told = (phase: LiveTurnActivity['phase'], toolName: string | null = null) =>
      workProgress(g, false, false, { liveActivity: live({ phase, toolName }) });

    expect(told('thinking')).toMatchObject({ label: 'Thinking…', trail: [{ id: 'tc1', text: 'Wrote parser.ts' }] });
    expect(told('preparing_tool', 'Bash')).toMatchObject({ label: 'Preparing a command…', trail: [{ text: 'Wrote parser.ts' }] });
    // Nothing runs and nothing is stated: the agent is between two steps.
    expect(told(null)).toMatchObject({ label: 'Working out the next step…', trail: [{ text: 'Wrote parser.ts' }] });
    expect(workProgress(g, true, false).label).toBe('Thinking…');
  });

  it('tells a lost connection to the model from a request the model failed, over the last step', () => {
    const g = baseGroup({ awaitingFirstWords: undefined, steps: 1, nodes: [call('Write', { file_path: 'parser.ts' }, true)] });

    expect(workProgress(g, false, false, { liveActivity: live({ phase: 'reconnecting' }) })).toMatchObject({
      label: 'No connection to the model. Retrying…',
      disconnected: true,
    });
    expect(workProgress(g, false, false, { liveActivity: live({ phase: 'retrying' }) })).toMatchObject({
      label: 'Model request failed. Retrying…',
      disconnected: false,
    });
  });

  it('expects quiet while a tool or a helper runs or the person is asked, not while the model is waited for', () => {
    const quiet = (nodes: WorkNode['nodes'], opts: { waitingForApproval?: boolean; phase?: LiveTurnActivity['phase'] } = {}): boolean =>
      workProgress(baseGroup({ awaitingFirstWords: undefined, steps: 1, nodes }), false, false, {
        liveActivity: live({ phase: opts.phase ?? null }),
        waitingForApproval: opts.waitingForApproval,
      }).quietExpected;

    expect(quiet([call('Bash', { command: 'pnpm test' }, false)])).toBe(true);
    expect(quiet([call('execute', { code: 'sleep(300)' }, false)])).toBe(true);
    expect(quiet([helper(null)])).toBe(true);
    expect(quiet([], { waitingForApproval: true })).toBe(true);
    expect(quiet([], { phase: 'waiting_approval' })).toBe(true);

    expect(quiet([call('Bash', { command: 'pnpm test' }, false)], { phase: 'reconnecting' })).toBe(false);
    expect(quiet([call('Bash', { command: 'pnpm test' }, true)])).toBe(false);
    expect(quiet([helper(20_000)])).toBe(false);
    expect(quiet([], { phase: 'thinking' })).toBe(false);
  });
});

describe('the trail of finished steps', () => {
  const trail = (nodes: WorkNode['nodes'], over: Partial<WorkNode> = {}): string[] =>
    workProgress(baseGroup({ awaitingFirstWords: undefined, steps: nodes.length, nodes, ...over }), false, false).trail.map((line) => line.text);

  it('tells the last three things done, oldest first', () => {
    expect(trail([
      call('Bash', { command: 'git status' }, true, { id: 'a' }),
      call('Grep', { pattern: 'useChat' }, true, { id: 'b' }),
      call('Edit', { file_path: 'src/store.ts' }, true, { id: 'c' }),
      call('Bash', { command: 'pnpm test' }, true, { id: 'd' }),
      call('Bash', { command: 'pnpm build' }, false, { id: 'e' }),
    ])).toEqual(['Searched for “useChat”', 'Edited store.ts', 'Ran the tests']);
  });

  it('tells steps of one kind in a row as one line, which keeps its place as it grows', () => {
    const nodes = [read('a', 'src/a.ts'), thought('t'), read('b', 'src/b.ts')];
    const group = (steps: WorkNode['nodes']) => workProgress(baseGroup({ awaitingFirstWords: undefined, nodes: steps }), false, false).trail;

    expect(group(nodes.slice(0, 1))).toEqual([{ id: 'a', text: 'Read a.ts' }]);
    expect(group(nodes)).toEqual([{ id: 'a', text: 'Looked through 2 files' }]);
    // The same file again is not one more file.
    expect(group([...nodes, read('c', 'src/a.ts')])).toEqual([{ id: 'a', text: 'Looked through 2 files' }]);
    expect(trail([call('Bash', { command: 'pnpm test' }, true, { id: 'x' }), call('Bash', { command: 'pnpm test a' }, true, { id: 'y' })])).toEqual(['Ran the tests']);
  });

  it('starts again after the agent’s own words, which stand above it', () => {
    expect(trail([read('a', 'a.ts'), said('m', 'Found it, fixing it now.'), call('Edit', { file_path: 'b.ts' }, true, { id: 'e' })])).toEqual(['Edited b.ts']);
    expect(trail([read('a', 'a.ts'), said('m', 'Found it.')])).toEqual([]);
  });

  it('leaves out what failed, what still runs and the wrappers of other steps', () => {
    expect(trail([
      call('Read', { file_path: 'missing.ts' }, true, { id: 'a', ok: false }),
      call('execute', { code: 'secret()' }, true, { id: 'b' }),
      call('Read', { file_path: 'now.ts' }, false, { id: 'c' }),
      thought('t'),
    ])).toEqual([]);
  });

  it('reads steps wherever the chat folds them', () => {
    const block = (id: string, name: string, input: Record<string, unknown>) => {
      const node = call(name, input, true, { id });
      if (node.kind !== 'block' || node.block.kind !== 'tool-call') throw new Error('expected a call');
      return node.block;
    };
    expect(trail([
      { kind: 'tool-group', id: 'g', tools: [block('a', 'web_fetch', { url: 'https://example.com/a' }), block('b', 'Bash', { command: 'pnpm lint' })] },
      { kind: 'block', block: { kind: 'live-tools', id: 'l', calls: [{ ...block('c', 'Glob', { pattern: '*.css' }), compact: { verb: 'Listing', noun: { one: 'file', other: 'files' } } }], closed: false } },
    ])).toEqual(['Read a page on example.com', 'Checked the code style', 'Looked for .css files']);
  });

  it('tells the work of helpers by its name', () => {
    const now = (...nodes: WorkNode['nodes']) => workProgress(baseGroup({ awaitingFirstWords: undefined, nodes }), false, false);
    expect(now(helper(null)).label).toBe('A helper is working on “Check the links”');
    expect(now(helper(null, 'a'), helper(null, 'b')).label).toBe('2 helpers are working');
    expect(now(helper(20_000)).trail).toEqual([{ id: 'sa1', text: 'A helper finished “Check the links”' }]);
  });

  it('is gone once the work is', () => {
    expect(trail([read('a', 'a.ts')], { active: undefined })).toEqual([]);
  });
});

describe('formatLiveWorkMeta', () => {
  it('shows elapsed time while heartbeats keep arriving, and shows silence only after true stream silence', () => {
    // 90s elapsed, last heartbeat 2s ago → active, NOT silent.
    expect(
      formatLiveWorkMeta({
        startedAtMs: 0,
        lastActivityAtMs: 88_000,
        nowMs: 90_000,
        quietExpected: false,
        disconnected: false,
      }),
    ).toEqual({ text: '1m 30s', silent: false });

    // True silence past threshold (3 minutes without any signal).
    const silent = formatLiveWorkMeta({
      startedAtMs: 0,
      lastActivityAtMs: 30_000,
      nowMs: 30_000 + Math.max(SILENCE_NOTICE_MS, 180_000),
      quietExpected: false,
      disconnected: false,
    });
    expect(silent.silent).toBe(true);
    expect(silent.text).toBe('No update for 3m');

    // A running tool, a helper or an open approval is quiet by nature: the clock stays, the last signal is in the tooltip.
    expect(
      formatLiveWorkMeta({
        startedAtMs: 0,
        lastActivityAtMs: 0,
        nowMs: 240_000,
        quietExpected: true,
        disconnected: false,
      }),
    ).toEqual({ text: '4m', silent: false, title: 'Last signal 4m ago' });
  });
});
