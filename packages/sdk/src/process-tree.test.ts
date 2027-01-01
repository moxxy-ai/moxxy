import type { ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { killTree } from './process-tree.js';

describe.skipIf(process.platform === 'win32')('ending a program with everything it started, on Windows', () => {
  const { platform } = process;
  let folder: string | undefined;
  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: platform });
    vi.unstubAllEnvs();
    if (folder) removeDirSync(folder);
  });

  it('is done by the taskkill of Windows itself, by its whole path', async () => {
    folder = mkdtempSync(path.join(tmpdir(), 'moxxy-kill-tree-'));
    const ended = path.join(folder, 'ended');
    // Here such a path is one long name, which is looked for on PATH.
    writeFileSync(path.join(folder, 'D:\\Windows\\System32\\taskkill.exe'), `#!/bin/sh\necho "$@" > ${ended}\n`, { mode: 0o755 });
    vi.stubEnv('SystemRoot', 'D:\\Windows');
    vi.stubEnv('PATH', folder);
    Object.defineProperty(process, 'platform', { value: 'win32' });

    killTree({ pid: 4711, exitCode: null, signalCode: null, kill: () => true } as unknown as ChildProcess, 'SIGTERM');

    await vi.waitFor(() => expect(readFileSync(ended, 'utf8')).toBe('/PID 4711 /T /F\n'));
  });
});
