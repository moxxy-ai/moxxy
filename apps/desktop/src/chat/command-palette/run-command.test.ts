import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  __setApiOverride,
  chatStore,
  composerDraftStore,
  reportAutoApprove,
  settleAutoApprove,
} from '@moxxy/client-core';
import { runSessionCommand } from './run-command';
import type { CommandInfo } from './types';

const WORKSPACE = 'w-run-command';
const FILE = { path: '/work/plan.txt', name: 'plan.txt' };
let calls: string[];
let waitingAtReset: number;
let info: { autoApprove: boolean; autoApproveFromAgent: boolean };

beforeEach(() => {
  calls = [];
  waitingAtReset = -1;
  info = { autoApprove: false, autoApproveFromAgent: false };
  __setApiOverride({
    invoke: async (cmd: string, args: { name?: string }) => {
      calls.push(cmd);
      if (cmd === 'session.newSession') waitingAtReset = chatStore.getQueue(WORKSPACE).length;
      if (cmd === 'session.info') return info;
      return cmd === 'session.runCommand' ? { kind: 'session-action', action: args.name } : undefined;
    },
    subscribe: () => () => {},
  } as never);
  chatStore.enqueue(WORKSPACE, 'for the old conversation', [FILE]);
});

afterEach(() => {
  composerDraftStore.dropWorkspace(WORKSPACE);
  chatStore.drop(WORKSPACE);
  __setApiOverride(null);
});

const command = (name: string): CommandInfo => ({ name, description: '' }) as CommandInfo;

describe.each(['new', 'clear'])('/%s with a message still waiting', (name) => {
  it('gives it back to the field instead of sending it to the cleared conversation', async () => {
    await runSessionCommand(WORKSPACE, command(name), '');

    expect(chatStore.getQueue(WORKSPACE)).toEqual([]);
    expect(composerDraftStore.peekDraft(WORKSPACE)).toEqual({ text: 'for the old conversation', attachments: [FILE] });
    if (name === 'new') expect(waitingAtReset).toBe(0);
  });
});

/** `/new` in a chat with auto-approve on, then what the new conversation is told. */
async function toldAfterNew(fromAgent: boolean): Promise<string[]> {
  info = { autoApprove: true, autoApproveFromAgent: fromAgent };
  reportAutoApprove(WORKSPACE, true);
  await runSessionCommand(WORKSPACE, command('new'), '');
  info = { autoApprove: false, autoApproveFromAgent: false };
  calls = [];
  await settleAutoApprove(WORKSPACE);
  return calls;
}

describe('/new with auto-approve on', () => {
  it("leaves the person's switch on in the new conversation", async () => {
    expect(await toldAfterNew(false)).toContain('session.setAutoApprove');
  });

  it("does not turn an agent's own setup into the person's switch", async () => {
    expect(await toldAfterNew(true)).not.toContain('session.setAutoApprove');
  });
});
