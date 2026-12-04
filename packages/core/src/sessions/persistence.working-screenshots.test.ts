import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { projectMessagesFromLog, TURN_SETTLED_SUBTYPE, WORKING_SCREENSHOTS_PLUGIN_ID, type MoxxyEvent } from '@moxxy/sdk';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { EventLog } from '../events/log.js';
import type { Logger } from '../logger.js';
import { SessionPersistence, restoreEvents } from './persistence.js';

// Screenshots Computer Use and Moxxy Browser take to see where to act next are
// working pictures: once a turn finishes, the newest is kept and the files of
// the others are deleted. Everything else stays exactly as before.

const SESSION = '01WORKINGSHOTS000000000000';
const tempDirs: string[] = [];
const opened: SessionPersistence[] = [];

afterEach(async () => {
  for (const persistence of opened.splice(0)) {
    await persistence.settleWrites();
    await persistence.flush();
  }
  await Promise.all(tempDirs.splice(0).map((dir) => removeDir(dir)));
});

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'moxxy-working-'));
  tempDirs.push(dir);
  return dir;
}

const warnings: string[] = [];
const logger: Logger = { debug() {}, info() {}, warn: (msg: string) => void warnings.push(msg), error() {}, child: () => logger };

const picture = (bytes = 48 * 1024): string => randomBytes(bytes).toString('base64');

type Body = Record<string, unknown>;
const shot = (base64: string, step: number): Body => ({
  type: 'tool_result',
  source: 'tool',
  callId: `c${step}`,
  ok: true,
  output: { mediaType: 'image/jpeg', base64, forModel: `Step ${step}.`, retention: 'working' },
});
const call = (step: number): Body => ({ type: 'tool_call_requested', source: 'model', callId: `c${step}`, name: 'computer_click', input: {} });
const prompt = (text = 'add 4 and 7', attachments?: unknown[]): Body => ({ type: 'user_prompt', source: 'user', text, ...(attachments ? { attachments } : {}) });
const answer: Body = { type: 'assistant_message', source: 'model', content: '11', stopReason: 'end_turn' };
const settled: Body = { type: 'plugin_event', source: 'system', pluginId: WORKING_SCREENSHOTS_PLUGIN_ID, subtype: TURN_SETTLED_SUBTYPE, payload: {} };

async function persisted(dir: string, seed: ReadonlyArray<MoxxyEvent> = []) {
  const log = new EventLog(seed);
  const persistence = new SessionPersistence({ sessionId: SESSION as never, cwd: '/tmp/p', dir, logger });
  opened.push(persistence);
  persistence.attach(log);
  const append = async (...bodies: Body[]): Promise<void> => {
    for (const body of bodies) await log.append({ sessionId: SESSION, turnId: 't1', ...body } as never);
    await persistence.settleWrites();
  };
  return { log, persistence, append };
}

const mediaDir = (dir: string): string => path.join(dir, `${SESSION}.media`);
const files = async (dir: string): Promise<string[]> => (await fs.readdir(mediaDir(dir)).catch(() => [] as string[])).sort();
const logText = async (dir: string): Promise<string> => fs.readFile(path.join(dir, `${SESSION}.jsonl`), 'utf8');

/** A turn of three Calculator steps that finished. */
async function finishedTurn(dir: string) {
  const shots = [picture(), picture(), picture()];
  const session = await persisted(dir);
  await session.append(prompt(), call(1), shot(shots[0]!, 1), call(2), shot(shots[1]!, 2), call(3), shot(shots[2]!, 3));
  return { ...session, shots };
}

describe('working screenshots on disk', () => {
  it('writes every working screenshot to a file of its own, even a small one, and marks it', async () => {
    const dir = await makeTempDir();
    const session = await persisted(dir);
    await session.append(prompt(), call(1), shot(picture(256), 1));
    expect(await files(dir)).toHaveLength(1);
    expect(await logText(dir)).toMatch(/"storedBase64":\{"file":"[0-9a-f]{64}\.jpg","chars":\d+,"working":true\}/);
  });

  it('deletes the files a finished turn closed and keeps the last one', async () => {
    const dir = await makeTempDir();
    const session = await finishedTurn(dir);
    expect(await files(dir)).toHaveLength(3);
    await session.append(answer, settled);
    const left = await files(dir);
    expect(left).toHaveLength(1);
    const kept = Buffer.from(session.shots[2]!, 'base64');
    expect((await fs.readFile(path.join(mediaDir(dir), left[0]!))).equals(kept)).toBe(true);
  });

  it('keeps every file of a turn that has not finished', async () => {
    const dir = await makeTempDir();
    const session = await finishedTurn(dir);
    await session.append({ type: 'abort', source: 'system', reason: 'stopped' });
    expect(await files(dir)).toHaveLength(3);
  });

  it('keeps a file another picture still points at', async () => {
    const dir = await makeTempDir();
    const same = picture();
    const session = await persisted(dir);
    await session.append(
      prompt('look', [{ kind: 'image', content: same, name: 'mine.jpg', mediaType: 'image/jpeg' }]),
      call(1),
      shot(same, 1),
      call(2),
      shot(picture(), 2),
      answer,
      settled,
    );
    // The closed screenshot was the same picture the person attached: its file stays.
    expect(await files(dir)).toHaveLength(2);
  });

  it('restores a closed screenshot as no picture, quietly, and sends the model the same request as before the restart', async () => {
    const dir = await makeTempDir();
    const session = await finishedTurn(dir);
    await session.append(answer, settled);
    const before = projectMessagesFromLog({ log: session.log } as never);

    warnings.length = 0;
    const restored = await restoreEvents(SESSION, dir, logger);
    const after = projectMessagesFromLog({ log: new EventLog(restored) } as never);

    expect(after).toEqual(before);
    expect(JSON.stringify(restored)).toContain('"base64":""');
    expect(warnings).toEqual([]);
  });

  it('finishes a cleanup the runner did not get to before it stopped', async () => {
    const dir = await makeTempDir();
    const session = await finishedTurn(dir);
    await session.append(answer);
    const kept = await files(dir);
    // The record of the finished turn reached the log, the deletion did not.
    const line = JSON.stringify({ id: 'x', seq: session.log.length, ts: 1, sessionId: SESSION, turnId: 't1', ...settled });
    await fs.appendFile(path.join(dir, `${SESSION}.jsonl`), `${line}\n`);
    expect(await files(dir)).toEqual(kept);

    const restored = await restoreEvents(SESSION, dir, logger);
    const resumed = await persisted(dir, restored);
    await resumed.persistence.settleWrites();
    await resumed.persistence.settleWrites();
    expect(await files(dir)).toHaveLength(1);
  });

  it('keeps screenshots in the log, as before, when pictures are not stored in files', async () => {
    const dir = await makeTempDir();
    const log = new EventLog();
    const persistence = new SessionPersistence({ sessionId: SESSION as never, cwd: '/tmp/p', dir, logger, storeImages: false });
    opened.push(persistence);
    persistence.attach(log);
    const base64 = picture();
    for (const body of [prompt(), call(1), shot(base64, 1), call(2), shot(picture(), 2), answer, settled]) {
      await log.append({ sessionId: SESSION, turnId: 't1', ...body } as never);
    }
    await persistence.settleWrites();
    expect(await files(dir)).toEqual([]);
    expect(await logText(dir)).toContain(base64);
  });
});
