import { describe, expect, it } from 'vitest';
import type { OpenCodeEvent } from './opencode-api.js';
import { OpenCodeHelpers } from './opencode-helpers.js';

const PARENT = 'ses_parent';
const CHILD = 'ses_child';

const event = (type: string, properties: Record<string, unknown>): OpenCodeEvent => ({ type, properties });
const taskPart = (background: boolean) =>
  event('message.part.updated', {
    sessionID: PARENT,
    part: {
      type: 'tool',
      tool: 'task',
      callID: 'call_1',
      sessionID: PARENT,
      state: { status: 'running', title: 'inspect', input: { description: 'inspect', prompt: 'p', ...(background ? { background: true } : {}) }, metadata: { sessionId: CHILD, ...(background ? { background: true } : {}) } },
    },
  });
const childText = (id: string, text: string, finished = true) =>
  event('message.part.updated', { sessionID: CHILD, part: { type: 'text', id, sessionID: CHILD, text, ...(finished ? { time: { start: 1, end: 2 } } : {}) } });
const childIdle = event('session.status', { sessionID: CHILD, status: { type: 'idle' } });

describe("OpenCode's subagents, read from its events", () => {
  it('ends a background subagent that failed with the reason OpenCode gives', () => {
    const helpers = new OpenCodeHelpers(() => PARENT);
    helpers.take(taskPart(true));
    helpers.take(event('session.error', { sessionID: CHILD, error: { name: 'APIError', data: { message: 'rate limited' } } }));

    expect(helpers.take(childIdle)).toEqual({ steps: [{ type: 'subagent_completed', id: 'call_1', text: '', error: 'rate limited' }], workChanged: true });
    expect(helpers.running()).toEqual([]);
  });

  it('keeps what a subagent did before the task call named its session, and shows it once named', () => {
    const helpers = new OpenCodeHelpers(() => PARENT);
    helpers.take(event('session.created', { sessionID: CHILD, info: { id: CHILD, parentID: PARENT } }));
    helpers.take(childText('prt_task', 'the task itself', false));
    helpers.take(childText('prt_1', 'Looking.'));

    expect(helpers.take(taskPart(true))).toEqual({ steps: [{ type: 'subagent_message', id: 'call_1', text: 'Looking.' }], workChanged: true });
  });

  it("ignores other conversations' sessions", () => {
    const helpers = new OpenCodeHelpers(() => PARENT);
    helpers.take(taskPart(true));

    expect(helpers.take(event('message.part.updated', { sessionID: 'ses_other', part: { type: 'text', id: 'x', text: 'hi', time: { end: 1 } } }))).toEqual({ steps: [], workChanged: false });
    expect(helpers.running()).toEqual([{ id: 'call_1', kind: 'agent', label: 'inspect' }]);
  });

  describe('what a subagent asks', () => {
    const NESTED = 'ses_nested';
    const running = (session: string, callID: string, tool: string, input: Record<string, unknown>) =>
      event('message.part.updated', { sessionID: session, part: { type: 'tool', tool, callID, sessionID: session, id: `prt_${callID}`, state: { status: 'running', input } } });
    const asked = (session: string, id: string, permission: string, metadata: Record<string, unknown>, callID?: string) =>
      event('permission.asked', { id, sessionID: session, permission, patterns: ['*'], metadata, always: ['*'], ...(callID ? { tool: { messageID: 'msg_1', callID } } : {}) });

    it("names the tool and the input of its call, a subagent's own subagent too", () => {
      const helpers = new OpenCodeHelpers(() => PARENT);
      helpers.take(running(NESTED, 'call_read', 'read', { filePath: '/etc/hosts' }));

      expect(helpers.take(asked(NESTED, 'per_1', 'external_directory', { filepath: '/etc/hosts', parentDir: '/etc' }, 'call_read')).ask).toMatchObject({
        id: 'per_1',
        callId: 'call_read',
        call: { name: 'Read', input: { file_path: '/etc/hosts' } },
        rawInput: { filepath: '/etc/hosts', parentDir: '/etc' },
      });
    });

    it('goes by the permission when it names no call Moxxy saw', () => {
      const helpers = new OpenCodeHelpers(() => PARENT);

      expect(helpers.take(asked(CHILD, 'per_1', 'bash', { command: 'ls' })).ask).toMatchObject({ callId: 'per_1', call: { name: 'Bash', input: { command: 'ls' } } });
    });

    it("is heard once, and the conversation's own asks are left to ACP", () => {
      const helpers = new OpenCodeHelpers(() => PARENT);

      expect(helpers.take(asked(PARENT, 'per_1', 'bash', { command: 'ls' })).ask).toBeUndefined();
      expect(helpers.take(asked(CHILD, 'per_2', 'bash', { command: 'ls' })).ask).toBeDefined();
      expect(helpers.asked({ id: 'per_2', sessionId: CHILD, permission: 'bash', callId: undefined, metadata: { command: 'ls' } })).toBeUndefined();
    });

    it('is over once the subagent works no more, or its OpenCode is gone', () => {
      const helpers = new OpenCodeHelpers(() => PARENT);
      const first = helpers.take(asked(CHILD, 'per_1', 'bash', { command: 'ls' })).ask;
      const second = helpers.take(asked(NESTED, 'per_2', 'bash', { command: 'ls' })).ask;

      helpers.take(childIdle);
      expect([first?.over.aborted, second?.over.aborted]).toEqual([true, false]);
      helpers.clear();
      expect(second?.over.aborted).toBe(true);
    });
  });

  it('leaves the end of a subagent the turn waits for to its task call', () => {
    const helpers = new OpenCodeHelpers(() => PARENT);
    helpers.take(taskPart(false));

    expect(helpers.running()).toEqual([]);
    expect(helpers.take(childIdle).steps).toEqual([]);
  });

  it('names the background work OpenCode prompted the conversation about, and whether it failed', () => {
    const helpers = new OpenCodeHelpers(() => PARENT);
    helpers.take(taskPart(true));
    const result = event('message.part.updated', { sessionID: PARENT, part: { type: 'text', synthetic: true, text: `<task id="${CHILD}" state="error">\n<summary>Background task failed: inspect</summary></task>` } });

    expect(helpers.take(result).finished).toEqual({ workId: 'call_1', label: 'inspect', failed: true });
  });

  it('stops only background work that still runs', () => {
    const helpers = new OpenCodeHelpers(() => PARENT);
    helpers.take(taskPart(true));

    expect(helpers.stop('call_9')).toBeUndefined();
    expect(helpers.stop('call_1')).toBe(CHILD);
    expect(helpers.take(childIdle).steps).toEqual([{ type: 'subagent_completed', id: 'call_1', text: '', stopped: true }]);
    expect(helpers.stop('call_1')).toBeUndefined();
  });
});
