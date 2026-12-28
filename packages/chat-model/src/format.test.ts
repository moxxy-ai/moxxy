import { describe, expect, it } from 'vitest';
import {
  subagentGroupHeader,
  subagentState,
  subagentToolsLabel,
  toolImagesLabel,
  buildCompactSummary,
  compactPreviewLine,
  describeToolCall,
  formatElapsed,
  formatToolActivity,
  formatTokensK,
  summarizeArgs,
} from './format.js';
import type { LiveToolCall } from './types.js';

function makeCall(
  name: string,
  compact: { verb: string; one: string; other: string; previewKey?: string },
  input: unknown,
): LiveToolCall {
  return {
    id: `id-${name}-${Math.random()}`,
    request: {
      type: 'tool_call_requested',
      callId: name as never,
      name,
      input,
    } as never,
    compact: {
      verb: compact.verb,
      noun: { one: compact.one, other: compact.other },
      previewKey: compact.previewKey,
    },
    outcome: null,
  };
}

describe('formatElapsed', () => {
  it('renders seconds below a minute', () => {
    expect(formatElapsed(0)).toBe('0s');
    expect(formatElapsed(12_000)).toBe('12s');
    expect(formatElapsed(59_000)).toBe('59s');
  });

  it('crosses the minute boundary with zero-padded seconds', () => {
    expect(formatElapsed(60_000)).toBe('1m 00s');
    expect(formatElapsed(3_599_000)).toBe('59m 59s');
  });

  it('crosses the hour boundary with zero-padded minutes', () => {
    expect(formatElapsed(3_600_000)).toBe('1h 00m');
    expect(formatElapsed(3_660_000)).toBe('1h 01m');
  });

  it('clamps negative input to 0s', () => {
    expect(formatElapsed(-5000)).toBe('0s');
  });
});

describe('formatTokensK', () => {
  it('returns null for null/undefined/negative', () => {
    expect(formatTokensK(null)).toBeNull();
    expect(formatTokensK(undefined)).toBeNull();
    expect(formatTokensK(-1)).toBeNull();
  });

  it('returns the raw count below 1000', () => {
    expect(formatTokensK(0)).toBe('0');
    expect(formatTokensK(999)).toBe('999');
  });

  it('returns a k-suffixed one-decimal value at/above 1000', () => {
    expect(formatTokensK(1000)).toBe('1.0k');
    expect(formatTokensK(65_300)).toBe('65.3k');
  });
});

describe('summarizeArgs', () => {
  it('returns empty string for null/undefined and empty object', () => {
    expect(summarizeArgs(null)).toBe('');
    expect(summarizeArgs(undefined)).toBe('');
    expect(summarizeArgs({})).toBe('');
  });

  it('truncates a top-level string argument', () => {
    const long = 'x'.repeat(200);
    const out = summarizeArgs(long);
    expect(out.length).toBeLessThanOrEqual(61); // 60 + ellipsis
    expect(out.endsWith('…')).toBe(true);
  });

  it('collapses newlines/tabs in a top-level string', () => {
    expect(summarizeArgs('a\n\tb')).toBe('a b');
  });

  it('renders non-object primitives via String()', () => {
    expect(summarizeArgs(42)).toBe('42');
    expect(summarizeArgs(true)).toBe('true');
  });

  it('joins object entries and caps the total at ARG_SUMMARY_MAX', () => {
    expect(summarizeArgs({ a: 1, b: 'two' })).toBe('a=1, b="two"');
    const wide = summarizeArgs({
      query: 'a'.repeat(50),
      user_intent: 'b'.repeat(50),
      design_type: 'c'.repeat(50),
    });
    expect(wide.length).toBeLessThanOrEqual(91); // 90 + ellipsis
    expect(wide.endsWith('…')).toBe(true);
  });
});

describe('buildCompactSummary', () => {
  it('returns empty string with no calls', () => {
    expect(buildCompactSummary([], true)).toBe('');
  });

  it('groups by tool name preserving insertion order and pluralizes counts', () => {
    const calls = [
      makeCall('Read', { verb: 'Reading', one: 'file', other: 'files' }, {}),
      makeCall('Grep', { verb: 'Searching for', one: 'pattern', other: 'patterns' }, {}),
      makeCall('Read', { verb: 'Reading', one: 'file', other: 'files' }, {}),
    ];
    // first verb keeps its casing; subsequent verbs are lowercased.
    expect(buildCompactSummary(calls, false)).toBe('Read 2 files, searched for 1 pattern');
  });

  it('appends an ellipsis only while in flight', () => {
    const calls = [makeCall('Read', { verb: 'Reading', one: 'file', other: 'files' }, {})];
    expect(buildCompactSummary(calls, true)).toBe('Reading 1 file…');
    expect(buildCompactSummary(calls, false)).toBe('Read 1 file');
  });
});

describe('formatToolActivity', () => {
  it('uses natural active and settled labels for common tools', () => {
    expect(formatToolActivity('Read', { file_path: 'src/app.ts' }, true)).toBe('Reading src/app.ts');
    expect(formatToolActivity('Read', { file_path: 'src/app.ts' }, false)).toBe('Read src/app.ts');
    expect(formatToolActivity('Grep', { pattern: 'needle', cwd: 'src' }, false)).toBe('Searched for needle in src');
    expect(formatToolActivity('Bash', { command: 'pnpm test' }, true)).toBe('Running pnpm test');
  });

  it('falls back to the tool name and compact argument summary', () => {
    expect(formatToolActivity('custom_tool', { id: 42 }, false)).toBe('Ran custom_tool · id=42');
  });
});

describe('background jobs', () => {
  it('says a background Bash command was started, not that it ran', () => {
    expect(formatToolActivity('Bash', { command: 'pnpm dev', background: true }, true)).toBe(
      'Starting pnpm dev in the background',
    );
    expect(formatToolActivity('Bash', { command: 'pnpm dev', background: true }, false)).toBe(
      'Started pnpm dev in the background',
    );
    expect(describeToolCall('Bash', { command: 'pnpm dev', background: true })).toEqual({
      name: 'Bash',
      detail: 'pnpm dev · in the background',
    });
  });

  it("says it of Claude's own background commands too", () => {
    expect(formatToolActivity('Bash', { command: 'pnpm dev', run_in_background: true }, false)).toBe('Started pnpm dev in the background');
    expect(formatToolActivity('Bash', { command: 'pnpm dev', run_in_background: false }, false)).toBe('Ran pnpm dev');
  });

  it('says which job Wait waits on and for what', () => {
    expect(formatToolActivity('Wait', { jobId: 'bg-1', until: 'ready on \\d+' }, true)).toBe(
      'Waiting for bg-1 to print ready on \\d+',
    );
    expect(formatToolActivity('Wait', { jobId: 'bg-1' }, false)).toBe('Waited for bg-1');
    expect(formatToolActivity('Wait', {}, true)).toBe('Waiting for any background job');
    expect(describeToolCall('Wait', { jobId: 'bg-1', until: 'ready' })).toEqual({
      name: 'Wait',
      detail: 'bg-1 · until ready',
    });
  });

  it('names the job StopJob ends', () => {
    expect(formatToolActivity('StopJob', { jobId: 'bg-2' }, true)).toBe('Stopping bg-2');
    expect(formatToolActivity('StopJob', { jobId: 'bg-2' }, false)).toBe('Stopped bg-2');
    expect(describeToolCall('StopJob', { jobId: 'bg-2' })).toEqual({ name: 'StopJob', detail: 'bg-2' });
  });
});

describe('compactPreviewLine', () => {
  it('uses previewKey when the field is a string', () => {
    const call = makeCall(
      'Read',
      { verb: 'Reading', one: 'file', other: 'files', previewKey: 'file_path' },
      { file_path: '/tmp/a.txt' },
    );
    expect(compactPreviewLine(call)).toBe('/tmp/a.txt');
  });

  it('falls back to summarizeArgs when previewKey is missing or non-string', () => {
    const noKey = makeCall('X', { verb: 'Doing', one: 'thing', other: 'things' }, { a: 1 });
    expect(compactPreviewLine(noKey)).toBe('a=1');
    const nonStr = makeCall(
      'X',
      { verb: 'Doing', one: 'thing', other: 'things', previewKey: 'k' },
      { k: 5 },
    );
    expect(compactPreviewLine(nonStr)).toBe('k=5');
  });
});

describe('toolImagesLabel', () => {
  it('names an image by its kind and decoded size', () => {
    expect(toolImagesLabel([{ mediaType: 'image/jpeg', base64: 'A'.repeat(3000) }])).toBe('image (JPEG, 2.2 KB)');
    expect(toolImagesLabel([{ mediaType: 'image/png', base64: 'AAAA' }])).toBe('image (PNG, 3 B)');
  });

  it('counts several images, with their kinds and their size together', () => {
    const jpeg = { mediaType: 'image/jpeg', base64: 'A'.repeat(3000) };
    expect(toolImagesLabel([jpeg, jpeg, { mediaType: 'image/png', base64: 'A'.repeat(3000) }])).toBe('3 images (JPEG, PNG, 6.6 KB)');
  });
});

describe('subagentToolsLabel', () => {
  it('counts the tool calls a subagent made', () => {
    expect(subagentToolsLabel({ toolCallCount: 1 }, 'call')).toBe('1 tool call');
    expect(subagentToolsLabel({ toolCallCount: 3 }, 'use')).toBe('3 tool uses');
  });

  it('says nothing when the agent that ran it does not report its tool calls', () => {
    expect(subagentToolsLabel({ toolCallCount: 0, toolsUnseen: true }, 'call')).toBeNull();
  });
});

describe('subagentState', () => {
  const agent = { completedAtMs: null, error: null } as const;

  it('tells a running subagent from one going on in the background, a finished one and a failed one', () => {
    expect(subagentState(agent)).toBe('running');
    expect(subagentState({ ...agent, backgrounded: true })).toBe('background');
    expect(subagentState({ ...agent, completedAtMs: 5 })).toBe('done');
    expect(subagentState({ ...agent, completedAtMs: 5, error: 'boom' })).toBe('failed');
  });
});

describe('subagentGroupHeader', () => {
  const agent = { completedAtMs: 5, error: null, agentType: 'Explore' } as const;
  const group = (agentType: string, agents: ReadonlyArray<{ completedAtMs: number | null; error: string | null; backgrounded?: boolean; continued?: boolean }>) => ({ agentType, agents });

  it('names the kind of the agents, in the same words on every screen', () => {
    expect(subagentGroupHeader(group('Explore', [agent, agent]))).toBe('2 Explore agents finished');
    expect(subagentGroupHeader(group('Explore', [{ ...agent, completedAtMs: null }]))).toBe('1 Explore agent running');
  });

  it('says no kind for a mixed batch or for agents of no particular kind', () => {
    expect(subagentGroupHeader(group('mixed', [agent, agent]))).toBe('2 agents finished');
    expect(subagentGroupHeader(group('default', [agent]))).toBe('1 agent finished');
  });

  it('says where a helper goes on or reported back from, and how many failed', () => {
    expect(subagentGroupHeader(group('default', [{ ...agent, completedAtMs: null, backgrounded: true }]))).toBe('1 agent in the background');
    expect(subagentGroupHeader(group('default', [{ ...agent, continued: true }]))).toBe('1 agent finished in the background');
    expect(subagentGroupHeader(group('default', [agent, { ...agent, error: 'boom' }]))).toBe('2 agents finished, 1 failed');
  });
});
