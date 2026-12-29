// The clean-up every test uses must remove a folder something still adds to for a moment.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { removeDir, removeDirSync } from '../tooling/vitest-preset/fs.js';

/** Another thread that keeps making folders in `dir` for a quarter of a second. */
const WRITER = `
const { workerData: { dir, started } } = require('node:worker_threads');
const { mkdirSync } = require('node:fs');
const end = Date.now() + 250;
for (let made = 0; Date.now() < end; made += 1) {
  try { mkdirSync(dir + '/late-' + made); } catch { /* removed meanwhile */ }
  if (made === 50) { Atomics.store(started, 0, 1); Atomics.notify(started, 0); }
}`;

for (const [name, remove] of Object.entries({ removeDir, removeDirSync })) {
  test(`${name} removes a folder another thread still writes to`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'moxxy-late-write-'));
    const started = new Int32Array(new SharedArrayBuffer(4));
    const writer = new Worker(WRITER, { eval: true, workerData: { dir, started } });
    const ended = new Promise((resolve) => writer.once('exit', resolve));
    await new Promise((resolve) => writer.once('online', resolve));
    assert.equal(Atomics.wait(started, 0, 0, 5000) === 'timed-out', false, 'the other thread writes');
    await remove(dir);
    await ended;
    assert.equal(existsSync(dir), false);
  });
}

test('a path that is not there is fine', async () => {
  const missing = join(tmpdir(), `moxxy-never-made-${process.pid}`);
  await removeDir(missing);
  removeDirSync(missing);
});
