import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { platformSocket } from '@moxxy/runner';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { expect, it } from 'vitest';
import { RunnerSupervisor } from './runner-supervisor';
import { configureErrorReports, pendingCrashForReview } from './telemetry/error-reports';

it.each([23, 0, 'stop'])('records only unexpected runner exits (%s)', async (exit) => {
  const original = process.env;
  const root = mkdtempSync(path.join(tmpdir(), 'runner-exit-'));
  const entry = path.join(root, 'exit.cjs');
  writeFileSync(entry, exit === 'stop' ? 'process.stdin.resume()' : `process.exit(${exit})`);
  process.env = { ...original, MOXXY_HOME: root, MOXXY_CLI_ENTRY: entry };
  configureErrorReports({
    endpoint: '',
    bundleRoot: root,
    appVersion: '1.0.0',
    platform: 'linux',
    arch: 'x64',
    environment: 'development',
  });
  const supervisor = new RunnerSupervisor(platformSocket(path.basename(root), path.join(root, 's.sock')));
  const ready = new Promise<void>((resolve) => {
    supervisor.on('change', () => {
      if (supervisor.snapshot().phase.phase === (exit === 'stop' ? 'spawning' : 'reconnecting')) resolve();
    });
  });
  const loop = supervisor.run();
  try {
    await ready;
    await supervisor.stop();
    await loop;
    if (exit === 23) {
      expect(pendingCrashForReview()).toMatchObject({
        process: 'runner', kind: 'crash', errorType: 'RunnerGone', errorCode: '23', frames: [],
        diagnostic: {
          state: { targetConnected: false },
          failure: { source: 'runner', cause: 'exit', phase: 'spawning', exitCode: 23 },
        },
      });
    } else {
      expect(pendingCrashForReview()).toBeNull();
    }
  } finally {
    await supervisor.stop();
    configureErrorReports(null);
    process.env = original;
    removeDirSync(root);
  }
});
