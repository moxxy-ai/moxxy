/**
 * Regression for u45-2: `writeIndex()` used to re-run ensureDir + ensureLogFile
 * (an `fs.open(logPath,'a')` + close) on EVERY 250ms debounced index flush. The
 * one-time setup is now memoized, so `fs.open` fires once (at attach), never
 * again from the index-write path.
 */

import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventLog } from '../events/log.js';
import { SessionPersistence, restoreEvents } from './persistence.js';
import { removeDir } from '@moxxy/vitest-preset/fs';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'moxxy-ready-'));
  tempDirs.push(dir);
  return dir;
}

const opened: SessionPersistence[] = [];

/** A persistence the cleanup waits for before it removes the test's folder. */
function openPersistence(...args: ConstructorParameters<typeof SessionPersistence>): SessionPersistence {
  const persistence = new SessionPersistence(...args);
  opened.push(persistence);
  return persistence;
}

afterEach(async () => {
  // Appends run in the background and a detach only schedules the last index
  // write; one that lands while the folder is being removed fails the removal
  // on Windows (ENOTEMPTY), so every write finishes first.
  for (const persistence of opened.splice(0)) {
    await persistence.settleWrites();
    await persistence.flush();
  }
  vi.restoreAllMocks();
  await Promise.all(tempDirs.splice(0).map((dir) => removeDir(dir)));
});

describe('SessionPersistence one-time setup (no per-flush open/close)', () => {
  it('opens the log file at most once across attach + many flushes', async () => {
    const dir = await makeTempDir();
    const id = '01READYONCE00000000000000A';
    const log = new EventLog();
    const persistence = openPersistence({ sessionId: id as never, cwd: '/tmp/p', dir });

    const openSpy = vi.spyOn(fs, 'open');
    const detach = persistence.attach(log);

    // Drive several index flushes (each bypasses the debounce).
    for (let i = 0; i < 5; i += 1) {
      await log.append({
        type: 'user_prompt',
        sessionId: id as never,
        turnId: `t${i}` as never,
        source: 'user',
        text: `msg ${i}`,
      });
      await persistence.flush();
    }
    detach();
    await persistence.flush();

    // Exactly one open for writing (the initial ensureLogFile) — not one per flush.
    expect(openSpy.mock.calls.filter(([, flags]) => flags !== 'r')).toHaveLength(1);

    // Sidecar still written correctly.
    const raw = await fs.readFile(path.join(dir, `${id}.json`), 'utf8');
    const meta = JSON.parse(raw) as { eventCount: number; firstPrompt: string | null };
    expect(meta.eventCount).toBe(5);
    expect(meta.firstPrompt).toBe('msg 0');
  });

  it('first append into a not-yet-created nested dir does not race ensureDir (u45-1)', async () => {
    // The first event arrives synchronously after attach, before the detached
    // ensureReady() resolves, into a sessions dir that does not exist yet.
    // appendFile(flag 'a') creates the file but NOT its parent dir, so without
    // serializing the append behind ensureReady() this ENOENT'd, latched the
    // "persistence degraded" warning, and lost the event.
    const base = await makeTempDir();
    const dir = path.join(base, 'deeply', 'nested', 'sessions'); // does not exist
    const id = '01READYRACE00000000000000B';
    const log = new EventLog();
    const persistence = openPersistence({ sessionId: id as never, cwd: '/tmp/p', dir });

    persistence.attach(log);
    // Append in the SAME tick as attach — before ensureReady() can resolve.
    await log.append({
      type: 'user_prompt',
      sessionId: id as never,
      turnId: 't0' as never,
      source: 'user',
      text: 'first ever event',
    });
    // restoreEvents reads the event log. flush() only waits for the index.
    await persistence.settleWrites();

    // Never went degraded, and the first event survived.
    expect(persistence.degraded).toBe(false);
    const restored = await restoreEvents(id, dir);
    expect(restored).toHaveLength(1);
    expect(restored[0]!.type).toBe('user_prompt');
  });
});
