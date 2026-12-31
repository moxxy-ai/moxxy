/**
 * A conversation that comes back to its saved agy chat, on the real `agy acp`
 * boundary: a stand-in program in a temporary home (fake-agy.testkit.ts).
 */
import { AgentSessionPool } from '@moxxy/agent-connection-kit';
import { AcpAgentProvider } from '@moxxy/plugin-provider-acp';
import type { AgentStepEvent, AgentStepRequest } from '@moxxy/sdk';
import { hurryPauses } from '@moxxy/testing';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startAgent } from './connection.js';
import { installFakeAgy, type FakeAgy, type FakeAgyOptions } from './fake-agy.testkit.js';
import { agent } from './index.js';

let agy: FakeAgy | undefined;
let normalPauses = (): void => undefined;
const sessions = new AgentSessionPool<never>({ limit: 4 });
afterEach(async () => {
  normalPauses();
  await sessions.endAll();
  agy?.remove();
});

const SAVED = '11111111-2222-4333-8444-555555555555';

/** One turn of a conversation whose chat agy saved as SAVED, with nobody there to answer a question. */
async function turn(options: FakeAgyOptions, before?: (agy: FakeAgy) => void, ask: AgentStepRequest['host']['ask'] = async () => ({ kind: 'unanswerable' })) {
  agy = installFakeAgy(options);
  agy.saveOwnChat(SAVED);
  before?.(agy);
  const provider = new AcpAgentProvider({ agent, startAgent, models: ['gemini-pro'], sessions });
  const events: AgentStepEvent[] = [];
  const req = {
    sessionId: 'conv', turnId: 'turn-2', cwd: tmpdir(), model: 'gemini-pro', mode: 'default', prompt: [{ type: 'text', text: 'which port?' }],
    tools: [], autoApprove: true, resumeSessionId: SAVED, signal: new AbortController().signal,
    earlierConversation: () => 'Person: use port 5433', host: { ask },
  } as unknown as AgentStepRequest;
  for await (const event of provider.agentStep(req)) events.push(event);
  return events;
}

describe.skipIf(process.platform === 'win32')('a conversation that returns to its agy chat', () => {
  it('goes on in the saved chat', async () => {
    const events = await turn({});

    expect(events).toContainEqual({ type: 'session', sessionId: SAVED });
    expect(events.filter((event) => event.type === 'session_replaced' || event.type === 'error')).toEqual([]);
  });

  it('goes on in a new chat, and says so, once the saved one is deleted', async () => {
    const events = await turn({}, (installed) => installed.deleteChat(SAVED));

    expect(events).toContainEqual({ type: 'session_replaced', notice: expect.stringMatching(/^Google Antigravity goes on in a new session because its earlier one no longer exists/) });
    expect(events.filter((event) => event.type === 'error')).toEqual([]);
  });

  it('says at once that the person has to sign in, and asks nothing about the chat', async () => {
    const ask = vi.fn(async () => ({ kind: 'unanswerable' as const }));

    const events = await turn({ needsSignIn: true }, undefined, ask);

    expect(events.filter((event) => event.type !== 'activity')).toEqual([{ type: 'error', message: expect.stringMatching(/^Google Antigravity is signed out .*`agy acp --login`/), retryable: false }]);
    expect(ask).not.toHaveBeenCalled();
    expect(agy?.saved().chats).toEqual([SAVED]);
  });

  it('keeps the chat when agy finds none while its file is there', async () => {
    normalPauses = hurryPauses();

    const events = await turn({ loadsNothing: true });

    expect(events.filter((event) => event.type !== 'activity')).toEqual([{ type: 'error', message: expect.stringContaining('The session was kept'), retryable: false }]);
    expect(agy?.saved().chats).toEqual([SAVED]);
  });
});
