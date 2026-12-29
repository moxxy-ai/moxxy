import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AUTO_APPROVE_PLUGIN_ID, AUTO_APPROVE_SUBTYPE, type MoxxyEvent } from '@moxxy/sdk';
import { pageEvents, readEventPage } from './persistence.js';
import { removeDir } from '@moxxy/vitest-preset/fs';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'moxxy-page-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => removeDir(dir)));
});

/** A contiguous 0..n-1 log of user_prompt events with predictable text. */
function makeLog(n: number, sessionId = 'pagesession'): MoxxyEvent[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `e${i}`,
    seq: i,
    ts: i,
    sessionId,
    turnId: `t${i}`,
    source: 'user',
    type: 'user_prompt',
    text: `m${i}`,
  })) as unknown as MoxxyEvent[];
}

async function writeLog(dir: string, id: string, events: MoxxyEvent[]): Promise<void> {
  const body = events.map((e) => JSON.stringify(e) + '\n').join('');
  await fs.writeFile(path.join(dir, `${id}.jsonl`), body, 'utf8');
}

describe('pageEvents (pure newest-first paging)', () => {
  it('newest page (before=null) returns the last `limit` events with a prevCursor', () => {
    const log = makeLog(10);
    const page = pageEvents(log, null, 3);
    expect(page.events.map((e) => e.seq)).toEqual([7, 8, 9]);
    // prevCursor is the seq of the oldest event in THIS page → pass it next.
    expect(page.prevCursor).toBe(7);
  });

  it('older page via prevCursor returns the events immediately preceding it', () => {
    const log = makeLog(10);
    const newest = pageEvents(log, null, 3); // [7,8,9], prevCursor 7
    const older = pageEvents(log, newest.prevCursor, 3);
    expect(older.events.map((e) => e.seq)).toEqual([4, 5, 6]);
    expect(older.prevCursor).toBe(4);
  });

  it('prevCursor is null once the page includes the start of history', () => {
    const log = makeLog(5);
    // Walk back from the newest until the start is reached.
    const p1 = pageEvents(log, null, 2); // [3,4] cursor 3
    expect(p1.prevCursor).toBe(3);
    const p2 = pageEvents(log, p1.prevCursor, 2); // [1,2] cursor 1
    expect(p2.events.map((e) => e.seq)).toEqual([1, 2]);
    expect(p2.prevCursor).toBe(1);
    const p3 = pageEvents(log, p2.prevCursor, 2); // [0] — start reached
    expect(p3.events.map((e) => e.seq)).toEqual([0]);
    expect(p3.prevCursor).toBeNull();
  });

  it('limit larger than history returns the whole log and a null cursor', () => {
    const log = makeLog(4);
    const page = pageEvents(log, null, 100);
    expect(page.events.map((e) => e.seq)).toEqual([0, 1, 2, 3]);
    expect(page.prevCursor).toBeNull();
  });

  it('empty log returns no events and a null cursor regardless of before', () => {
    expect(pageEvents([], null, 5)).toEqual({ events: [], prevCursor: null });
    expect(pageEvents([], 3, 5)).toEqual({ events: [], prevCursor: null });
  });

  it('a non-finite `before` cursor degrades to the newest page (no NaN prevCursor)', () => {
    const log = makeLog(10);
    // `pageEvents` is exported public API; a corrupt cursor (NaN / Infinity from
    // a hand-edited or wire-mangled page request) must not poison the result.
    // Worst case if unguarded: every `seq < NaN` is false → empty page with
    // `prevCursor: NaN`, which JSON-serializes to `null` and wedges the walk.
    for (const bad of [NaN, Infinity, -Infinity, 1.5] as number[]) {
      const page = pageEvents(log, bad, 3);
      // Treated as the newest page (before=null) — last `limit` events.
      expect(page.events.map((e) => e.seq)).toEqual([7, 8, 9]);
      expect(page.prevCursor).toBe(7);
      expect(Number.isNaN(page.prevCursor as number)).toBe(false);
    }
    // Empty-log path also never emits a NaN cursor for a bad `before`.
    expect(pageEvents([], NaN, 5)).toEqual({ events: [], prevCursor: null });
  });

  it('walking all pages reconstructs the full log exactly once, in order', () => {
    const log = makeLog(23);
    const collected: number[] = [];
    let before: number | null = null;
    // Guard the loop so a paging bug can't spin forever.
    for (let guard = 0; guard < 100; guard += 1) {
      const page: ReturnType<typeof pageEvents> = pageEvents(log, before, 5);
      collected.unshift(...page.events.map((e) => e.seq));
      if (page.prevCursor === null) break;
      before = page.prevCursor;
    }
    expect(collected).toEqual(log.map((e) => e.seq));
  });
});

describe('readEventPage (paged JSONL reader)', () => {
  it('pages the newest events off disk without materializing the whole log', async () => {
    const dir = await makeTempDir();
    const id = 'disk1';
    await writeLog(dir, id, makeLog(8, id));
    const page = await readEventPage(id, { before: null, limit: 3 }, dir);
    expect(page.events.map((e) => (e as { text?: string }).text)).toEqual(['m5', 'm6', 'm7']);
    expect(page.prevCursor).toBe(5);
  });

  /** A window shows whether tools ask before the chat's process is there to say so. */
  it('tells the auto-approve in force, also when the switch is not on the page', async () => {
    const dir = await makeTempDir();
    const id = 'disk-approve';
    const log = makeLog(8, id);
    const flip = (seq: number, enabled: boolean): MoxxyEvent => ({
      ...log[seq]!,
      type: 'plugin_event',
      pluginId: AUTO_APPROVE_PLUGIN_ID,
      subtype: AUTO_APPROVE_SUBTYPE,
      payload: { enabled },
    }) as unknown as MoxxyEvent;
    log[1] = flip(1, false);
    log[2] = flip(2, true);
    await writeLog(dir, id, log);
    await writeLog(dir, 'disk-no-switch', makeLog(8, 'disk-no-switch'));

    expect((await readEventPage(id, { before: null, limit: 3 }, dir)).autoApprove).toBe(true);
    expect((await readEventPage(id, { before: 2, limit: 1 }, dir)).autoApprove).toBe(true);
    expect(await readEventPage('disk-no-switch', { before: null, limit: 3 }, dir)).not.toHaveProperty('autoApprove');
  });

  it('steps to the older page via prevCursor', async () => {
    const dir = await makeTempDir();
    const id = 'disk2';
    await writeLog(dir, id, makeLog(8, id));
    const newest = await readEventPage(id, { before: null, limit: 3 }, dir);
    const older = await readEventPage(id, { before: newest.prevCursor, limit: 3 }, dir);
    expect(older.events.map((e) => e.seq)).toEqual([2, 3, 4]);
    expect(older.prevCursor).toBe(2);
  });

  it('returns prevCursor=null at the start of history', async () => {
    const dir = await makeTempDir();
    const id = 'disk3';
    await writeLog(dir, id, makeLog(3, id));
    const page = await readEventPage(id, { before: 1, limit: 10 }, dir);
    expect(page.events.map((e) => e.seq)).toEqual([0]);
    expect(page.prevCursor).toBeNull();
  });

  it('treats a missing log file as empty history (no throw)', async () => {
    const dir = await makeTempDir();
    await expect(readEventPage('never-written', { before: null, limit: 5 }, dir)).resolves.toEqual({
      events: [],
      prevCursor: null,
    });
  });

  it('agrees with pageEvents on an empty/missing log for any before/limit (incl. limit 0)', async () => {
    // The disk reader delegates clamping to pageEvents, so the two paths cannot
    // diverge — pin it, including the limit===0 corner the wire schema forbids
    // but a direct in-process caller could still hit.
    const dir = await makeTempDir();
    for (const before of [null, 5] as const) {
      for (const limit of [0, 3]) {
        await expect(readEventPage('missing', { before, limit }, dir)).resolves.toEqual(
          pageEvents([], before, limit),
        );
      }
    }
  });

  it('skips a corrupt line and pages the survivors deterministically', async () => {
    const dir = await makeTempDir();
    const id = 'disk4';
    const events = makeLog(5, id);
    const body =
      events
        .slice(0, 2)
        .map((e) => JSON.stringify(e) + '\n')
        .join('') +
      '{not json\n' +
      events
        .slice(2)
        .map((e) => JSON.stringify(e) + '\n')
        .join('');
    await fs.writeFile(path.join(dir, `${id}.jsonl`), body, 'utf8');
    const page = await readEventPage(id, { before: null, limit: 10 }, dir);
    // The corrupt line is dropped; the four survivors page in seq order.
    expect(page.events.map((e) => e.seq)).toEqual([0, 1, 2, 3, 4]);
    expect(page.prevCursor).toBeNull();
  });

  it('does NOT rewrite the file on disk (read-only reader)', async () => {
    const dir = await makeTempDir();
    const id = 'disk5';
    // A gapped/corrupt log — restoreEvents would repair it, readEventPage must not.
    const body = '{corrupt\n' + makeLog(2, id).map((e) => JSON.stringify(e) + '\n').join('');
    await fs.writeFile(path.join(dir, `${id}.jsonl`), body, 'utf8');
    const before = await fs.readFile(path.join(dir, `${id}.jsonl`), 'utf8');
    await readEventPage(id, { before: null, limit: 10 }, dir);
    const after = await fs.readFile(path.join(dir, `${id}.jsonl`), 'utf8');
    expect(after).toBe(before);
  });
});
