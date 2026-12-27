import { describe, expect, it } from 'vitest';
import type { OpenCodeEvent } from './opencode-api.js';
import { OpenCode2Work } from './opencode2-work.js';

const PARENT = 'ses_parent';
const CHILD = 'ses_child';
const event = (type: string, properties: Record<string, unknown>): OpenCodeEvent => ({ type, properties });
const quiet = { steps: [], workChanged: false };

/** What OpenCode 2 sends as the conversation starts a subagent (checked with 2.1.4 and 2.6.7). */
const startsHelper = (callId = 'call_1', session = CHILD, description = 'inspect'): OpenCodeEvent[] => [
  event('session.tool.input.started', { sessionID: PARENT, id: callId, name: 'subagent' }),
  event('session.tool.called', { sessionID: PARENT, id: callId, input: { agent: 'general', description, prompt: 'p' } }),
  event('session.created', { sessionID: session, parentID: PARENT, title: description }),
  event('session.tool.progress', { sessionID: PARENT, id: callId, metadata: { sessionID: session, status: 'running' } }),
  event('session.tool.success', { sessionID: PARENT, id: callId, metadata: { sessionID: session, status: 'running' } }),
  event('session.execution.started', { sessionID: session }),
];
const startsCommand = (id: string, session = PARENT, command = 'npm run dev'): OpenCodeEvent[] => [
  event('session.tool.input.started', { sessionID: session, id: `call_${id}`, name: 'shell' }),
  event('session.tool.called', { sessionID: session, id: `call_${id}`, input: { command } }),
  event('shell.created', { id, command, sessionID: session }),
];
const answered = (id: string, session = PARENT) => event('session.tool.success', { sessionID: session, id: `call_${id}`, metadata: { status: 'running', shellID: id } });
const exited = (id: string, more: Record<string, unknown> = {}) => event('shell.exited', { id, status: 'exited', exit: 0, output: '', cut: false, ...more });
const result = (metadata: Record<string, unknown>) => event('session.inbox.enqueued', { sessionID: PARENT, metadata });
const helperResult = (state: string, childID = CHILD) => result({ source: 'subagent', childID, state });
const commandResult = (shellID: string) => result({ source: 'shell', shellID, state: 'completed' });

function following(...events: OpenCodeEvent[]) {
  const work = new OpenCode2Work(() => PARENT);
  for (const one of events) work.take(one);
  return work;
}

describe("OpenCode 2's subagents, read from its events", () => {
  it('are background work from their start to their end, with what they do and say', () => {
    const work = new OpenCode2Work(() => PARENT);
    const changes = startsHelper().map((one) => work.take(one).workChanged);
    expect(changes.filter(Boolean)).toHaveLength(1);
    expect(work.running()).toEqual([{ id: 'call_1', kind: 'agent', label: 'inspect' }]);
    expect(work.knows('call_1')).toBe(true);
    expect(work.inBackground('call_1')).toBe(true);

    work.take(event('session.tool.input.started', { sessionID: CHILD, id: 'call_read', name: 'read' }));
    expect(work.take(event('session.tool.called', { sessionID: CHILD, id: 'call_read', input: { path: 'notes.txt' } }))).toEqual({
      steps: [{ type: 'subagent_tool_call', id: 'call_1', name: 'Read', input: { file_path: 'notes.txt' } }],
      workChanged: false,
    });
    expect(work.take(event('session.text.ended', { sessionID: CHILD, text: 'Two lines.' }))).toEqual({ steps: [{ type: 'subagent_message', id: 'call_1', text: 'Two lines.' }], workChanged: false });
    expect(work.busy()).toBe(true);
    expect(work.take(event('session.execution.succeeded', { sessionID: CHILD }))).toEqual({ steps: [{ type: 'subagent_completed', id: 'call_1', text: 'Two lines.' }], workChanged: true });
    expect(work.running()).toEqual([]);
    expect(work.busy()).toBe(false);
  });

  it('end with why they failed, or as stopped', () => {
    const failed = following(...startsHelper());
    expect(failed.take(event('session.execution.failed', { sessionID: CHILD, error: { type: 'provider', message: 'rate limited' } })).steps).toEqual([{ type: 'subagent_completed', id: 'call_1', text: '', error: 'rate limited' }]);
    const stopped = following(...startsHelper());
    expect(stopped.take(event('session.execution.interrupted', { sessionID: CHILD, reason: 'user' })).steps).toEqual([{ type: 'subagent_completed', id: 'call_1', text: '', stopped: true }]);
  });

  it('name the turn OpenCode starts with their result', () => {
    const finished = (end: string, state: string) =>
      following(...startsHelper(), event(`session.execution.${end}`, { sessionID: CHILD })).take(helperResult(state)).finished;

    expect(finished('succeeded', 'completed')).toEqual({ workId: 'call_1', label: 'inspect', how: 'finished' });
    expect(finished('failed', 'error')).toEqual({ workId: 'call_1', label: 'inspect', how: 'failed' });
    expect(finished('interrupted', 'cancelled')).toEqual({ workId: 'call_1', label: 'inspect', how: 'was stopped' });
    // Up to 2.2 OpenCode hands on a stopped one's result before it says that it stopped.
    expect(following(...startsHelper()).take(helperResult('cancelled')).finished).toEqual({ workId: 'call_1', label: 'inspect', how: 'was stopped' });
    expect(following(...startsHelper()).take(helperResult('completed', 'ses_other'))).toEqual(quiet);
  });

  it('go on while a command they left running does: OpenCode wakes them with its result', () => {
    const work = following(...startsHelper(), ...startsCommand('sh_1', CHILD, 'npm test'), answered('sh_1', CHILD));
    expect(work.running().map((one) => one.label)).toEqual(['inspect', 'npm test']);

    expect(work.take(event('session.execution.succeeded', { sessionID: CHILD }))).toEqual(quiet);
    // Its result for now wakes the conversation, though the subagent is not done.
    expect(work.take(helperResult('running')).finished).toEqual({ workId: 'call_1', label: 'inspect', how: 'goes on' });
    work.take(exited('sh_1'));
    expect(work.running().map((one) => one.label)).toEqual(['inspect']);
    work.take(event('session.execution.started', { sessionID: CHILD }));
    work.take(event('session.text.ended', { sessionID: CHILD, text: 'Tests pass.' }));
    expect(work.take(event('session.execution.succeeded', { sessionID: CHILD })).steps).toEqual([{ type: 'subagent_completed', id: 'call_1', text: 'Tests pass.' }]);
  });

  it('go on while a subagent of their own does', () => {
    const NESTED = 'ses_nested';
    const work = following(...startsHelper(), event('session.created', { sessionID: NESTED, parentID: CHILD }), event('session.execution.started', { sessionID: NESTED }));

    expect(work.take(event('session.execution.succeeded', { sessionID: CHILD }))).toEqual(quiet);
    work.take(event('session.execution.succeeded', { sessionID: NESTED }));
    work.take(event('session.execution.started', { sessionID: CHILD }));
    expect(work.take(event('session.execution.succeeded', { sessionID: CHILD })).workChanged).toBe(true);
  });

  it('given another task are a new work each time', () => {
    const work = following(...startsHelper(), event('session.text.ended', { sessionID: CHILD, text: 'First.' }), event('session.execution.succeeded', { sessionID: CHILD }));
    work.take(event('session.tool.input.started', { sessionID: PARENT, id: 'call_2', name: 'subagent' }));
    work.take(event('session.tool.called', { sessionID: PARENT, id: 'call_2', input: { sessionID: CHILD, description: 'and now', prompt: 'more' } }));
    work.take(event('session.tool.success', { sessionID: PARENT, id: 'call_2', metadata: { sessionID: CHILD, status: 'running' } }));
    work.take(event('session.execution.started', { sessionID: CHILD }));

    expect(work.running()).toEqual([{ id: 'call_2', kind: 'agent', label: 'and now' }]);
    expect(work.knows('call_1')).toBe(true);
    expect(work.take(event('session.text.ended', { sessionID: CHILD, text: 'Second.' })).steps).toEqual([{ type: 'subagent_message', id: 'call_2', text: 'Second.' }]);
    expect(work.take(event('session.execution.succeeded', { sessionID: CHILD })).steps).toEqual([{ type: 'subagent_completed', id: 'call_2', text: 'Second.' }]);
  });

  it('that the turn waits for are left to the turn', () => {
    const work = following(...startsHelper().slice(0, 4), event('session.execution.started', { sessionID: CHILD }));

    expect(work.running()).toEqual([]);
    expect(work.take(event('session.execution.succeeded', { sessionID: CHILD }))).toEqual(quiet);
    expect(work.take(event('session.tool.success', { sessionID: PARENT, id: 'call_1', metadata: { sessionID: CHILD, status: 'completed' } }))).toEqual(quiet);
  });
});

describe("OpenCode 2's commands, read from its events", () => {
  it('are background work once their call answered while they run, until they end with what they printed', () => {
    const work = following(...startsCommand('sh_1'));
    expect(work.running()).toEqual([]);

    expect(work.take(answered('sh_1'))).toEqual({ steps: [], workChanged: true });
    expect(work.running()).toEqual([{ id: 'sh_1', kind: 'command', label: 'npm run dev' }]);
    expect(work.runs('sh_1')).toBe(true);
    expect(work.take(exited('sh_1', { output: 'half\n\u001b[32mready\u001b[0m\n', cut: true }))).toEqual({
      steps: [{ type: 'background_work_ended', id: 'sh_1', kind: 'command', label: 'npm run dev', status: 'completed', output: 'ready\n' }],
      workChanged: true,
    });
    expect(work.running()).toEqual([]);
    expect(work.runs('sh_1')).toBe(false);
    expect(work.take(commandResult('sh_1')).finished).toEqual({ workId: 'sh_1', label: 'npm run dev', how: 'finished' });
  });

  it('say how they ended', () => {
    const endOf = (more: Record<string, unknown>, stopped = false) => {
      const work = following(...startsCommand('sh_1'), answered('sh_1'));
      if (stopped) work.stop('sh_1');
      const { steps } = work.take(exited('sh_1', more));
      const how = work.take(commandResult('sh_1')).finished?.how;
      return [steps[0]?.type === 'background_work_ended' ? steps[0].status : undefined, how];
    };

    expect(endOf({ exit: 1 })).toEqual(['failed', 'failed']);
    expect(endOf({ exit: 143 }, true)).toEqual(['stopped', 'was stopped']);
    // Ended by a signal, OpenCode gives no exit code; `killed` is its own way to end one.
    expect(endOf({ exit: undefined })).toEqual(['stopped', 'was stopped']);
    expect(endOf({ exit: undefined, status: 'killed' })).toEqual(['stopped', 'was stopped']);
  });

  it('the turn waited for are not background work, nor those of other conversations', () => {
    const work = following(...startsCommand('sh_1'), ...startsCommand('sh_2', 'ses_other'), answered('sh_2', 'ses_other'));

    expect(work.take(exited('sh_1'))).toEqual(quiet);
    expect(work.take(answered('sh_1'))).toEqual(quiet);
    expect(work.take(exited('sh_2'))).toEqual(quiet);
    expect(work.running()).toEqual([]);
  });
});

describe('the conversation itself in OpenCode 2', () => {
  it('works from the start of a run to its end', () => {
    const work = new OpenCode2Work(() => PARENT);

    expect(work.take(event('session.execution.started', { sessionID: PARENT })).status).toBe('busy');
    for (const end of ['succeeded', 'failed', 'interrupted']) expect(work.take(event(`session.execution.${end}`, { sessionID: PARENT })).status).toBe('idle');
    expect(work.take(event('session.execution.started', { sessionID: 'ses_other' }))).toEqual(quiet);
  });
});

describe('stopping one work', () => {
  it('names what OpenCode runs it as, and only while it runs', () => {
    const work = following(...startsHelper(), ...startsCommand('sh_1'), answered('sh_1'));

    expect(work.stop('call_1')).toBe(CHILD);
    expect(work.stop('sh_1')).toBe('sh_1');
    expect(work.stop('gone')).toBeUndefined();
    work.take(event('session.execution.succeeded', { sessionID: CHILD }));
    work.take(exited('sh_1'));
    expect(work.stop('call_1')).toBeUndefined();
    expect(work.stop('sh_1')).toBeUndefined();
  });

  it('ends a stopped subagent as stopped, also when it only waited for its command', () => {
    const work = following(...startsHelper(), ...startsCommand('sh_1', CHILD), answered('sh_1', CHILD), event('session.execution.succeeded', { sessionID: CHILD }));
    work.stop('call_1');
    expect(work.take(exited('sh_1', { exit: undefined })).steps.map((step) => step.type)).toEqual(['background_work_ended']);

    // The command's result wakes it, and the plugin ends that at once.
    work.take(event('session.execution.started', { sessionID: CHILD }));
    expect(work.take(event('session.execution.interrupted', { sessionID: CHILD })).steps).toEqual([{ type: 'subagent_completed', id: 'call_1', text: '', stopped: true }]);
    expect(work.running()).toEqual([]);
  });

  it('that failed leaves its end as it comes', () => {
    const work = following(...startsHelper());
    work.stop('call_1');
    work.unstop('call_1');

    expect(work.take(event('session.execution.succeeded', { sessionID: CHILD })).steps).toEqual([{ type: 'subagent_completed', id: 'call_1', text: '' }]);
  });
});
