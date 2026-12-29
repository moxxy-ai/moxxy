/**
 * OpenCode's file changes as Moxxy diffs. The updates are shaped as OpenCode
 * 1.18 sends them over ACP: a finished call carries the tool's own output and
 * metadata in `rawOutput`, and for an edit only the replaced text in `content`.
 */
import { describe, expect, it } from 'vitest';
import { LentWorkingPictures } from '@moxxy/agent-connection-kit';
import type { AcpSessionUpdate } from './protocol.js';
import { AcpTurnTranslator, shownCall } from './translate.js';

const started = (id: string, tool: string, rawInput: Record<string, unknown>): AcpSessionUpdate => ({
  sessionUpdate: 'tool_call',
  toolCallId: id,
  title: tool,
  kind: 'edit',
  status: 'in_progress',
  rawInput,
});
const finished = (id: string, output: string, metadata: Record<string, unknown>, content: unknown[] = []): AcpSessionUpdate => ({
  sessionUpdate: 'tool_call_update',
  toolCallId: id,
  status: 'completed',
  content: [{ type: 'content', content: { type: 'text', text: output } }, ...content],
  rawOutput: { output, metadata },
});

describe('the file tools of OpenCode 2, which call the file `path`', () => {
  it.each([
    ['read', 'read', { path: 'src/price.js' }, { name: 'Read', input: { file_path: 'src/price.js' } }],
    ['write', 'edit', { path: 'notes.txt', content: 'hi' }, { name: 'Write', input: { file_path: 'notes.txt', content: 'hi' } }],
    ['edit', 'edit', { path: 'notes.txt', oldString: 'hi', newString: 'hello' }, { name: 'Edit', input: { file_path: 'notes.txt', old_string: 'hi', new_string: 'hello' } }],
  ] as const)('names the file of a %s', (tool, kind, input, shown) => {
    expect(shownCall(tool, kind, input)).toEqual(shown);
  });
});

describe("OpenCode's own skill tool", () => {
  const call = (id: string, skill: Record<string, unknown>): AcpSessionUpdate => ({ sessionUpdate: 'tool_call', toolCallId: id, title: 'skill', kind: 'other', status: 'in_progress', rawInput: skill });
  const failed = (id: string, why: string): AcpSessionUpdate => ({ sessionUpdate: 'tool_call_update', toolCallId: id, status: 'failed', content: [{ type: 'content', content: { type: 'text', text: why } }] });
  const loaded = (name: string) => ({ name: 'load_skill', input: { name } });

  it.each([
    ['OpenCode 1', { name: 'deploy' }],
    ['OpenCode 2', { id: 'deploy' }],
    ["OpenCode 2, with a skill of Moxxy's", { id: 'moxxy:deploy' }],
  ])('names the skill it opens: %s', (_which, input) => {
    expect(shownCall('skill', 'other', input)).toEqual({ name: 'Skill', input: { name: 'deploy' } });
  });

  it('shows a skill of its own as it opens it', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');

    expect(t.update(call('1', { id: 'deploy' }))).toEqual([{ type: 'tool_call', callId: '1', name: 'Skill', input: { name: 'deploy' } }]);
  });

  it('leaves out only the skill Moxxy gave it, when it opens two at once', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');
    t.update(call('1', { id: 'moxxy:deploy' }));
    t.update(call('2', { id: 'moxxy:invoices' }));
    t.noteToolResult(loaded('invoices'), { ok: true, output: 'Steps' });

    expect(t.update(finished('1', 'Kept steps', {}))).toEqual([
      { type: 'tool_call', callId: '1', name: 'Skill', input: { name: 'deploy' } },
      { type: 'tool_result', callId: '1', ok: true, output: 'Kept steps' },
    ]);
    expect(t.update(finished('2', 'Steps', {}))).toEqual([]);
  });

  it('keeps what was said before a skill Moxxy gave it, also when it reports the call only once it is over, and twice', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');
    t.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'I will look.' } });
    t.update({ sessionUpdate: 'tool_call', toolCallId: '1', title: 'skill', kind: 'other', status: 'pending', rawInput: { id: 'moxxy:deploy' } });
    t.noteToolResult(loaded('deploy'), { ok: true, output: 'Steps' });

    expect(t.update(finished('1', 'Steps', {}))).toEqual([{ type: 'message', text: 'I will look.', stopReason: 'tool_use' }]);
    expect(t.update(finished('1', 'Steps', {}))).toEqual([]);
  });

  it('shows that it could not open a skill Moxxy gave it', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');
    t.noteToolResult(loaded('deploy'), { ok: true, output: 'Steps' });
    t.update(call('1', { id: 'moxxy:deploy' }));

    expect(t.update(failed('1', 'Unable to load skill'))).toContainEqual({ type: 'tool_result', callId: '1', ok: false, error: 'Unable to load skill' });
  });
});

describe("OpenCode's file changes", () => {
  it('show an edit as a diff, from the unified diff in its metadata', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');
    t.update(started('e1', 'edit', { filePath: '/repo/src/db.ts', oldString: 'const port = 5432;', newString: 'const port = 5433;' }));
    const diff =
      'Index: /repo/src/db.ts\n===================================================================\n--- /repo/src/db.ts\n+++ /repo/src/db.ts\n' +
      '@@ -1,2 +1,2 @@\n const host = "x";\n-const port = 5432;\n+const port = 5433;\n';

    const [result] = t.update(
      finished('e1', 'Edit applied successfully.', { diagnostics: {}, diff, filediff: { file: '/repo/src/db.ts', additions: 1, deletions: 1 }, truncated: false }, [
        { type: 'diff', path: '/repo/src/db.ts', oldText: 'const port = 5432;', newText: 'const port = 5433;' },
      ]),
    );

    expect(result).toMatchObject({
      type: 'tool_result',
      callId: 'e1',
      ok: true,
      output: { display: { kind: 'file-diff', path: 'src/db.ts', mode: 'update', added: 1, removed: 1 } },
    });
    const output = (result as { output: { forModel: string; display: { hunks: Array<{ lines: Array<{ newNo?: number }> }> } } }).output;
    expect(output.forModel).toContain('Edit applied successfully.');
    expect(output.display.hunks[0]?.lines[2]?.newNo).toBe(2);
  });

  it('show a new file as all added, from the content it was given', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');
    t.update(started('w1', 'write', { filePath: '/repo/notes.md', content: '# Notes\nport 5433\n' }));

    const [result] = t.update(finished('w1', 'Wrote file successfully.', { diagnostics: {}, filepath: '/repo/notes.md', exists: false, truncated: false }));

    expect(result).toMatchObject({ output: { display: { kind: 'file-diff', path: 'notes.md', mode: 'create', added: 2, removed: 0 } } });
  });

  it('keep the text when a write replaced a file whose old content OpenCode does not send', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');
    t.update(started('w2', 'write', { filePath: '/repo/notes.md', content: 'new\n' }));

    expect(t.update(finished('w2', 'Wrote file successfully.', { filepath: '/repo/notes.md', exists: true }))).toEqual([
      { type: 'tool_result', callId: 'w2', ok: true, output: 'Wrote file successfully.' },
    ]);
  });
});

describe("OpenCode's images", () => {
  it('keep the image a finished call sends, such as an image file it read, with its text', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');
    t.update({ sessionUpdate: 'tool_call', toolCallId: 'r1', title: 'read', kind: 'read', status: 'in_progress', rawInput: { filePath: '/repo/shot.png' } });

    const [result] = t.update({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'r1',
      status: 'completed',
      content: [
        { type: 'content', content: { type: 'text', text: 'Image read successfully' } },
        { type: 'content', content: { type: 'image', mimeType: 'image/png', data: 'iVBOR' } },
      ],
      rawOutput: { output: 'Image read successfully', metadata: {} },
    });

    expect(result).toEqual({
      type: 'tool_result',
      callId: 'r1',
      ok: true,
      output: { forModel: 'Image read successfully', mediaType: 'image/png', base64: 'iVBOR' },
    });
  });

  it('keep every different image a finished call sends, in order', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');
    t.update({ sessionUpdate: 'tool_call', toolCallId: 'r2', title: 'screens', kind: 'other', status: 'in_progress', rawInput: {} });
    const image = (data: string) => ({ type: 'content', content: { type: 'image', mimeType: 'image/png', data } }) as const;

    const [result] = t.update({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'r2',
      status: 'completed',
      content: [{ type: 'content', content: { type: 'text', text: 'Two screens' } }, image('ONE'), image('ONE'), image('TWO')],
      rawOutput: { output: 'Two screens', metadata: {} },
    });

    expect(result).toMatchObject({ output: { base64: 'ONE', moreImages: [{ mediaType: 'image/png', base64: 'TWO' }] } });
  });

  // OpenCode runs Moxxy's tools inside its own `execute` tool and reports their pictures again.
  const executeReturning = (t: AcpTurnTranslator, data: string[], id = 'x1') => {
    t.update({ sessionUpdate: 'tool_call', toolCallId: id, title: 'execute', kind: 'other', status: 'in_progress', rawInput: {} });
    const [result] = t.update({
      sessionUpdate: 'tool_call_update',
      toolCallId: id,
      status: 'completed',
      content: [
        { type: 'content', content: { type: 'text', text: 'Clicked' } },
        ...data.map((d) => ({ type: 'content', content: { type: 'image', mimeType: 'image/jpeg', data: d } }) as const),
      ],
      rawOutput: { output: 'Clicked', metadata: {} },
    });
    return result;
  };

  it('omits just the recalled image echoed by an active execute call, preserving its other images', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');
    t.update({ sessionUpdate: 'tool_call', toolCallId: 'x1', title: 'execute', status: 'in_progress' });
    t.noteToolResult({ name: 'recall', input: {} }, { ok: true, output: {
      restoredAttachment: { seq: 0, index: 0 }, base64: 'CARD', mediaType: 'image/jpeg',
    } });

    expect(executeReturning(t, ['CARD', 'CHART'])).toMatchObject({
      output: { forModel: 'Clicked', base64: 'CHART' },
    });
    expect(executeReturning(t, ['CARD'], 'later')).toMatchObject({ output: { base64: 'CARD' } });
  });

  it("mark a copy of Moxxy's working screenshots as working too, so it is not kept after the work", () => {
    const lent = new LentWorkingPictures();
    lent.note({ mediaType: 'image/jpeg', base64: 'SHOT1', retention: 'working' });
    lent.note({ mediaType: 'image/jpeg', base64: 'SHOT2', retention: 'working' });

    const result = executeReturning(new AcpTurnTranslator('moxxy_', '/repo', lent), ['SHOT1', 'SHOT2']);

    expect(result).toMatchObject({ output: { base64: 'SHOT1', moreImages: [{ base64: 'SHOT2' }], retention: 'working' } });
  });

  it('keep a picture as a result when any of it is not a lent working screenshot', () => {
    const lent = new LentWorkingPictures();
    lent.note({ mediaType: 'image/jpeg', base64: 'SHOT1', retention: 'working' });

    const result = executeReturning(new AcpTurnTranslator('moxxy_', '/repo', lent), ['SHOT1', 'CHART']);

    expect(result).toMatchObject({ output: { base64: 'SHOT1' } });
    expect((result as { output: object }).output).not.toHaveProperty('retention');
  });
});

describe("OpenCode's todo list", () => {
  it('shows the list OpenCode wrote as the result of its todowrite call', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');
    t.update({ sessionUpdate: 'tool_call', toolCallId: 'td1', title: 'todowrite', kind: 'other', status: 'pending', rawInput: {} });
    const todos = [
      { content: 'Create a.txt containing a', status: 'completed', priority: 'high' },
      { content: 'Create b.txt containing b', status: 'in_progress', priority: 'high' },
    ];
    const shown = t.update({ sessionUpdate: 'tool_call_update', toolCallId: 'td1', status: 'in_progress', kind: 'other', title: 'todowrite', rawInput: { todos } });

    const [result] = t.update({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'td1',
      status: 'completed',
      title: '1 todos',
      content: [{ type: 'content', content: { type: 'text', text: JSON.stringify(todos, null, 2) } }],
      rawOutput: { output: JSON.stringify(todos, null, 2), metadata: {} },
    });

    expect(shown).toEqual([{ type: 'tool_call', callId: 'td1', name: 'TodoWrite', input: { todos } }]);
    expect(result).toMatchObject({
      type: 'tool_result',
      ok: true,
      output: {
        display: {
          kind: 'step-list',
          steps: [
            { text: 'Create a.txt containing a', status: 'completed' },
            { text: 'Create b.txt containing b', status: 'in_progress' },
          ],
        },
      },
    });
  });

  it("shows an ACP agent's plan as a call of its own", () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');

    const events = t.update({ sessionUpdate: 'plan', entries: [{ content: 'Read the code', priority: 'high', status: 'pending' }] });

    expect(events).toMatchObject([
      { type: 'tool_call', name: 'update_plan' },
      { type: 'tool_result', ok: true, output: { display: { kind: 'step-list', steps: [{ text: 'Read the code', status: 'pending' }] } } },
    ]);
    expect((events[0] as { callId: string }).callId).toBe((events[1] as { callId: string }).callId);
  });
});

describe("OpenCode's subagents", () => {
  const launched = (t: AcpTurnTranslator) => {
    t.update({ sessionUpdate: 'tool_call', toolCallId: 'task1', title: 'task', kind: 'think', status: 'pending', rawInput: {} });
    return t.update({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'task1',
      status: 'in_progress',
      rawInput: { description: 'List files', prompt: 'list the files', subagent_type: 'general' },
    });
  };

  it('show a task OpenCode hands to a subagent as a subagent, whose own tools OpenCode does not report', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');

    expect(launched(t)).toEqual([
      { type: 'subagent_started', id: 'task1', label: 'List files', agentType: 'general', prompt: 'list the files', toolsUnseen: true },
    ]);
  });

  it("end it with the subagent's answer, without OpenCode's wrapping", () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');
    launched(t);
    const output = '<task id="ses_1" state="completed">\n<task_result>\nTwo files: a.txt, notes.txt.\n</task_result>\n</task>';

    expect(
      t.update({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'task1',
        status: 'completed',
        content: [{ type: 'content', content: { type: 'text', text: output } }],
        rawOutput: { output, metadata: { sessionId: 'ses_1' } },
      }),
    ).toEqual([{ type: 'subagent_completed', id: 'task1', text: 'Two files: a.txt, notes.txt.' }]);
  });

  it('end it with the reason when the subagent failed', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');
    launched(t);

    expect(
      t.update({ sessionUpdate: 'tool_call_update', toolCallId: 'task1', status: 'failed', content: [{ type: 'content', content: { type: 'text', text: 'model refused' } }] }),
    ).toEqual([{ type: 'subagent_completed', id: 'task1', text: '', error: 'model refused' }]);
  });

  it('keep a subagent OpenCode started in the background running: its end comes later', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');
    launched(t);
    const output = '<task id="ses_2" state="running">\n<summary>Background task started</summary>\n<task_result>\nThe task is working in the background.\n</task_result>\n</task>';

    expect(
      t.update({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'task1',
        status: 'completed',
        content: [{ type: 'content', content: { type: 'text', text: output } }],
        rawOutput: { output },
      }),
    ).toEqual([]);
  });
});


// OpenCode 2 names the tool `subagent` and answers a background start in prose (2.1.4, recorded).
describe("OpenCode 2's subagents", () => {
  const input = { agent: 'general', description: 'Run delayed shell command', prompt: 'Run sleep 8, then reply DONE.', background: true };
  const launched = (t: AcpTurnTranslator) => {
    t.update({ sessionUpdate: 'tool_call', toolCallId: 'call_1', title: 'subagent', kind: 'think', status: 'pending', rawInput: {} });
    return t.update({ sessionUpdate: 'tool_call_update', toolCallId: 'call_1', status: 'in_progress', kind: 'think', title: 'subagent', rawInput: input });
  };

  it('show a subagent call as a subagent of the agent it names', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');

    expect(launched(t)).toEqual([
      { type: 'subagent_started', id: 'call_1', label: 'Run delayed shell command', agentType: 'general', prompt: 'Run sleep 8, then reply DONE.', toolsUnseen: true },
    ]);
  });

  const leftInBackground = (t: AcpTurnTranslator) =>
    t.update({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'call_1',
      status: 'completed',
      content: [{ type: 'content', content: { type: 'text', text: 'The subagent is working in the background (sessionID: ses_child). You will be notified automatically when it finishes.' } }],
      rawOutput: { metadata: { sessionID: 'ses_child', status: 'running', truncated: false } },
    });

  it('leave a subagent working in the background open while OpenCode 2 tells of its end', () => {
    const leftWorking = new Set<string>();
    const t = new AcpTurnTranslator('moxxy_', '/repo', undefined, leftWorking, () => true);
    launched(t);
    expect([...leftWorking]).toEqual([]);

    expect(leftInBackground(t)).toEqual([]);
    expect([...leftWorking]).toEqual(['call_1']);
  });

  // `acp` alone reports neither what it does next nor its end: nothing would ever close it.
  it('close a subagent working in the background when nothing tells of its end', () => {
    const leftWorking = new Set<string>();
    const t = new AcpTurnTranslator('moxxy_', '/repo', undefined, leftWorking);
    launched(t);

    expect(leftInBackground(t)).toEqual([{ type: 'subagent_completed', id: 'call_1', text: 'Started in the background. It works on there.' }]);
    expect([...leftWorking]).toEqual(['call_1']);
  });
});

describe('a call the agent only asks about, as OpenCode 2 does for a subagent of its own', () => {
  const ask = { toolCallId: 'call_9', title: 'npm test', kind: 'execute' as const, status: 'pending' as const, rawInput: { command: 'npm test' } };

  it('is closed at the end of the turn with what the person decided, since the agent reports nothing more of it', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');
    t.callFor(ask);
    t.decided('call_9', true);
    t.callFor({ ...ask, toolCallId: 'call_10' });
    t.decided('call_10', false);

    expect(t.finish()).toEqual([
      { type: 'tool_result', callId: 'call_9', ok: true, output: 'Allowed. It goes on in the background.' },
      { type: 'tool_result', callId: 'call_10', ok: false, error: 'Not allowed, so it did not run.' },
    ]);
  });

  it('is left to the agent once it reports it', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');
    t.callFor(ask);
    t.decided('call_9', true);
    t.update({ sessionUpdate: 'tool_call_update', toolCallId: 'call_9', status: 'in_progress', kind: 'execute', title: 'npm test', rawInput: { command: 'npm test' } });

    expect(t.finish()).toEqual([]);
  });
});

describe('ACP presentation across agents', () => {
  it('displays the actual before/after diff when an agent supplies no OpenCode metadata', () => {
    const t = new AcpTurnTranslator('mcp_moxxy_', '/repo');
    t.update(started('change', 'Edit notes', { TargetFile: '/repo/notes.md' }));
    const events = t.update({
      sessionUpdate: 'tool_call_update', toolCallId: 'change', status: 'completed',
      content: [{ type: 'diff', path: '/repo/notes.md', oldText: 'old', newText: 'new' }],
    });
    expect(events).toMatchObject([{ type: 'tool_result', ok: true, output: {
      display: { kind: 'file-diff', path: 'notes.md', added: 1, removed: 1 },
    } }]);
  });
  it('keeps the original terminal output when the agent reports only a raw string', () => {
    const t = new AcpTurnTranslator('mcp_moxxy_');
    t.update({ sessionUpdate: 'tool_call', toolCallId: 'cmd', status: 'in_progress', title: 'Run', kind: 'execute' });
    expect(t.update({ sessionUpdate: 'tool_call_update', toolCallId: 'cmd', status: 'completed', rawOutput: '  zażółć\n' }))
      .toMatchObject([{ type: 'tool_result', ok: true, output: '  zażółć\n' }]);
  });
});

describe('ACP calls described by a title', () => {
  it('uses the full command when showing a request to the permission engine', () => {
    const t = new AcpTurnTranslator('mcp_moxxy_');
    const { call } = t.callFor({ toolCallId: 'c', title: 'Run printf…', kind: 'execute', rawInput: { CommandLine: 'printf hello', Cwd: '/tmp/work' } });
    expect(call).toMatchObject({ name: 'Bash', input: { command: 'printf hello', cwd: '/tmp/work' } });
  });

  it('identifies file changes by the actual target instead of a shortened title', () => {
    const t = new AcpTurnTranslator('mcp_moxxy_');
    const { call } = t.callFor({ toolCallId: 'w', title: 'Write hello…', kind: 'edit', rawInput: { TargetFile: '/tmp/file', CodeContent: 'hello' } });
    expect(call).toMatchObject({ name: 'Write', input: { file_path: '/tmp/file', content: 'hello' } });
  });

  it('shows a lent tool only once and keeps unrelated calls and shell commands visible', () => {
    const t = new AcpTurnTranslator('mcp_moxxy_');
    expect(t.update(started('direct', 'Run mcp_moxxy_call_tool?', { name: 'browser_open' }))).toEqual([]);
    expect(t.update(started('proxy', 'MCP Tool call_tool', { ServerName: 'moxxy', ToolName: 'call_tool', Arguments: { name: 'computer_click' } }))).toEqual([]);
    expect(t.update(started('other', 'MCP Tool call_tool', { ServerName: 'other', ToolName: 'call_tool' }))).toHaveLength(1);
    expect(t.update(started('shell', 'Run mcp_moxxy_call_tool?', { CommandLine: 'printf test' }))).toHaveLength(1);
    expect(t.update(finished('direct', 'done', {}))).toEqual([]);
  });
});

it('routes the actual Antigravity file request through the Write policy', () => {
  const t = new AcpTurnTranslator('mcp_moxxy_');
  const { call } = t.callFor({ toolCallId: 'w', title: 'File denied.txt', kind: 'edit', rawInput: { Content: 'TEST', Path: 'denied.txt' } });
  expect(call).toEqual({ name: 'Write', input: { file_path: 'denied.txt', content: 'TEST' } });
});

describe('ACP ephemeral activity signals', () => {
  it('signals tool preparation on pending tool calls and thinking on empty thought chunks without emitting premature tool_call events', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');

    expect(
      t.update({ sessionUpdate: 'tool_call', toolCallId: 'p1', title: 'write', kind: 'edit', status: 'pending', rawInput: {} }),
    ).toEqual([{ type: 'activity', phase: 'preparing_tool', toolName: 'Write' }]);
    expect(
      t.update({ sessionUpdate: 'tool_call', toolCallId: 'p2', title: 'websearch', kind: 'search', status: 'pending', rawInput: {} }),
    ).toEqual([{ type: 'activity', phase: 'searching', toolName: 'web_search' }]);
    expect(
      t.update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: '' } }),
    ).toEqual([{ type: 'activity', phase: 'thinking' }]);
    expect(
      t.update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'non_text' } }),
    ).toEqual([{ type: 'activity', phase: 'thinking' }]);
    // Pending tool still emits its real tool_call once in_progress arrives with arguments.
    expect(
      t.update({ sessionUpdate: 'tool_call_update', toolCallId: 'p1', status: 'in_progress', rawInput: { filePath: '/repo/a.ts', content: 'x' } }),
    ).toEqual([{ type: 'tool_call', callId: 'p1', name: 'Write', input: { file_path: '/repo/a.ts', content: 'x' } }]);
  });

  it('names a search of the files by its tool: only a web search is one of the web', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');
    const pending = (title: string) => t.update({ sessionUpdate: 'tool_call', toolCallId: title, title, kind: 'search', status: 'pending', rawInput: {} });

    expect(pending('grep')).toEqual([{ type: 'activity', phase: 'preparing_tool', toolName: 'Grep' }]);
    expect(pending('glob')).toEqual([{ type: 'activity', phase: 'preparing_tool', toolName: 'Glob' }]);
  });

  it('says OpenCode tries a request again, and tells a lost connection from a failed request', () => {
    const t = new AcpTurnTranslator('moxxy_', '/repo');
    const retry = (value: unknown) => t.update({ sessionUpdate: 'session_info_update', _meta: { 'opencode/retry': value } });
    const failure = (type: string) => ({ attempt: 2, nextRetryAt: '2026-12-23T03:21:54.863Z', error: { type, message: 'it failed' } });

    expect(retry(failure('provider.transport'))).toEqual([{ type: 'activity', phase: 'reconnecting' }]);
    expect(retry(failure('provider.rate_limit'))).toEqual([{ type: 'activity', phase: 'retrying' }]);
    // OpenCode clears the note as each attempt starts: nothing has come back yet.
    expect(retry(null)).toEqual([]);
  });
});
