import { randomBytes } from 'node:crypto';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { moxxyToolsHandler, type McpCallResult } from '@moxxy/agent-connection-kit';
import {
  collectTurn,
  EventLog,
  mediaDirOf,
  newSessionId,
  newTurnId,
  restoreSessionEvents,
  Session,
  SessionPersistence,
  silentLogger,
} from '@moxxy/core';
import { defaultModePlugin } from '@moxxy/mode-default';
import type { LLMProvider, SessionId } from '@moxxy/sdk';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { recallTool } from '@moxxy/tools-builtin';

async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), 'moxxy-recall-'));
  onTestFinished(() => removeDir(dir));
  return dir;
}

function persist(dir: string, sessionId: SessionId, log: EventLog, storeImages: boolean) {
  const persistence = new SessionPersistence({ dir, sessionId, cwd: dir, storeImages, logger: silentLogger });
  const detach = persistence.attach(log);
  return async () => {
    await persistence.settleWrites();
    detach();
    await persistence.flush();
  };
}

async function savedPicture(dir: string, storeImages: boolean) {
  const sessionId = newSessionId();
  const turnId = newTurnId();
  const log = new EventLog();
  const close = persist(dir, sessionId, log, storeImages);
  const bytes = randomBytes(32 * 1024).toString('base64');
  const prompt = await log.append({
    sessionId,
    turnId,
    source: 'user',
    type: 'user_prompt',
    text: 'Keep my card.',
    attachments: [{ kind: 'image', name: 'card.jpg', mediaType: 'image/jpeg', content: bytes }],
  });
  const reply = await log.append({ sessionId, turnId, source: 'model', type: 'assistant_message', content: 'OK', stopReason: 'end_turn' });
  await log.append({
    sessionId,
    turnId,
    source: 'system',
    type: 'compaction',
    compactor: 'segments',
    summary: 'The person attached a card.',
    replacedRange: [prompt.seq, reply.seq],
    tokensSaved: 4000,
  });
  await close();
  return { sessionId, bytes, key: `${prompt.seq}:0` };
}

// Drive the real agent tool host as an MCP client. Capture exactly what goes over the wire.
async function recallFromReopened(dir: string, sessionId: SessionId, queries: string[], deny = false) {
  const session = new Session({
    cwd: dir,
    sessionId,
    log: new EventLog(await restoreSessionEvents(sessionId, dir, silentLogger)),
    logger: silentLogger,
    permissionResolver: { check: async () => ({ mode: 'deny', reason: 'Unexpected prompt' }) },
  });
  const close = persist(dir, sessionId, session.log, true);
  try {
    session.tools.register(recallTool);
    session.pluginHost.registerStatic(defaultModePlugin);
    if (deny) await session.permissions.addDeny({ name: 'recall', reason: 'Blocked by test policy' });
    const replies: McpCallResult[] = [];
    const client: LLMProvider = {
      name: 'mcp-client',
      models: [{ id: 'mcp', contextWindow: 100_000, supportsTools: true, supportsStreaming: true }],
      stream() {
        throw new Error('Expected an agent connection');
      },
      async *agentStep(req) {
        const tools = moxxyToolsHandler(req.tools, req.host);
        for (const attachment of queries) replies.push(await tools.call('recall', { attachment }, req.signal));
        yield { type: 'message', text: 'Done' };
      },
    };
    session.providers.register({ name: client.name, models: client.models, createClient: () => client }, client);
    session.providers.setActive(client.name);
    await collectTurn(session, 'Read the attached card again.');
    return replies;
  } finally {
    await close();
    await session.close();
  }
}

it.each([true, false])(
  'delivers the exact recalled image after compaction and restart, storing only its reference (files=%s)',
  async (storeImages) => {
    const dir = await tempDir();
    const card = await savedPicture(dir, storeImages);
    const replies = await recallFromReopened(dir, card.sessionId, [card.key, 'card.jpg', card.key]);
    expect(replies).toHaveLength(3);
    for (const reply of replies) {
      expect(reply.isError).not.toBe(true);
      expect(reply.content.map((block) => block.type)).toEqual(['text', 'image']);
      expect(reply.content[1]).toEqual({ type: 'image', data: card.bytes, mimeType: 'image/jpeg' });
    }
    const lines = await readFile(join(dir, `${card.sessionId}.jsonl`), 'utf8');
    expect(lines.split(card.bytes)).toHaveLength(storeImages ? 1 : 2);
    const events = await restoreSessionEvents(card.sessionId, dir, silentLogger);
    expect(events.filter((e) => e.type === 'tool_result').map((e) => e.output)).toEqual(
      Array.from({ length: 3 }, () => expect.objectContaining({ restoredAttachment: { seq: 0, index: 0 } }))
    );
    expect(events.flatMap((e) => (e.type === 'user_prompt' ? e.attachments ?? [] : []))).toHaveLength(1);
    if (storeImages) expect(await readdir(mediaDirOf(dir, card.sessionId))).toHaveLength(1);
  }
);

it('limits same-named images to this conversation and honors a standing denial', async () => {
  const dir = await tempDir();
  const first = await savedPicture(dir, true);
  const other = await savedPicture(dir, true);
  const [allowed] = await recallFromReopened(dir, first.sessionId, ['card.jpg']);
  expect(allowed?.content[1]).toEqual({ type: 'image', data: first.bytes, mimeType: 'image/jpeg' });
  const [denied] = await recallFromReopened(dir, other.sessionId, ['card.jpg'], true);
  expect(denied).toMatchObject({ isError: true, content: [{ type: 'text' }] });
});

it('reports when the saved image is missing instead of promising an image', async () => {
  const dir = await tempDir();
  const card = await savedPicture(dir, true);
  await removeDir(mediaDirOf(dir, card.sessionId));
  const [reply] = await recallFromReopened(dir, card.sessionId, ['card.jpg']);
  expect(reply).toMatchObject({
    isError: true,
    content: [{ type: 'text', text: expect.stringMatching(/unavailable|could not read/i) }],
  });
});
