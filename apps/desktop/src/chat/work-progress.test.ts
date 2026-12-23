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

const call = (name: string, input: Record<string, unknown>, done: boolean): WorkNode['nodes'][number] => ({
  kind: 'block',
  block: {
    kind: 'tool-call',
    id: 'tc1',
    request: { ...step, id: asEventId('r1'), type: 'tool_call_requested', source: 'model', callId: asToolCallId('c1'), name, input },
    outcome: done ? { ...step, id: asEventId('o1'), type: 'tool_result', source: 'tool', callId: asToolCallId('c1'), ok: true, output: 'ok' } : null,
  },
});

const helper = (completedAtMs: number | null): WorkNode['nodes'][number] => ({
  kind: 'block',
  block: {
    kind: 'subagent', id: 'sa1', childSessionId: 'child', label: 'Check', agentType: 'default', startedAtMs: 10_000, completedAtMs,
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
    expect(workProgress(g, false, false, { liveActivity: live({ phase: 'preparing_tool', toolName: 'Write' }) }).label).toBe('Preparing Write…');
    expect(workProgress(g, false, false, { liveActivity: live({ phase: 'preparing_tool', toolName: 'Bash' }) }).label).toBe('Preparing command…');
    expect(workProgress(g, false, false, { liveActivity: live({ phase: 'searching' }) }).label).toBe('Searching the web…');
    expect(workProgress(g, false, false, { liveActivity: live({ phase: 'writing' }) }).label).toBe('Writing…');
    expect(workProgress(g, false, false, { liveActivity: live({ phase: 'thinking' }), waitingForApproval: true }).label).toBe('Waiting for approval…');
    expect(workProgress(g, false, false, { liveActivity: live({ phase: 'thinking' }), connectionPhase: 'reconnecting' }).label).toBe('Reconnecting…');
    expect(workProgress(g, false, false, { liveActivity: live({ phase: 'thinking' }), connectionPhase: 'failed' }).label).toBe('Connection lost');
  });

  it('keeps the last confirmed past-tense step while exposing model thinking as secondary phase', () => {
    const doneWrite = call('Write', { file_path: 'parser.ts' }, true);
    const g = baseGroup({ awaitingFirstWords: undefined, steps: 1, nodes: [doneWrite] });

    const progress = workProgress(g, false, false, { liveActivity: live({ phase: 'thinking' }) });
    expect(progress.label).toBe('Wrote parser.ts');
    expect(progress.secondaryPhase).toBe('Thinking');

    // A new concrete action (preparing the next tool) replaces the completed step caption.
    const nextPrep = workProgress(g, false, false, { liveActivity: live({ phase: 'preparing_tool', toolName: 'Bash' }) });
    expect(nextPrep.label).toBe('Preparing command…');
    expect(nextPrep.secondaryPhase).toBeNull();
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

describe('formatLiveWorkMeta', () => {
  it('shows elapsed time while heartbeats keep arriving, and shows silence only after true stream silence', () => {
    // 90s elapsed, last heartbeat 2s ago → active, NOT silent.
    expect(
      formatLiveWorkMeta({
        startedAtMs: 0,
        lastActivityAtMs: 88_000,
        nowMs: 90_000,
        secondaryPhase: null,
        quietExpected: false,
        disconnected: false,
      }),
    ).toEqual({ text: '1m 30s', silent: false });

    // Secondary phase beside elapsed time when caption shows last confirmed step.
    expect(
      formatLiveWorkMeta({
        startedAtMs: 0,
        lastActivityAtMs: 83_000,
        nowMs: 84_000,
        secondaryPhase: 'Thinking',
        quietExpected: false,
        disconnected: false,
      }),
    ).toEqual({ text: 'Thinking · 1m 24s', silent: false });

    // True silence past threshold (3 minutes without any signal).
    const silent = formatLiveWorkMeta({
      startedAtMs: 0,
      lastActivityAtMs: 30_000,
      nowMs: 30_000 + Math.max(SILENCE_NOTICE_MS, 180_000),
      secondaryPhase: 'Thinking',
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
        secondaryPhase: null,
        quietExpected: true,
        disconnected: false,
      }),
    ).toEqual({ text: '4m', silent: false, title: 'Last signal 4m ago' });
  });
});
