import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import os, { homedir } from 'node:os';
import path from 'node:path';
import { RunnerPool, socketFor, UNBOUND_ID } from './runner-pool';

const orig = { ...process.env };
beforeEach(() => {
  process.env = { ...orig };
  delete process.env.MOXXY_RUNNER_SOCKET;
  delete process.env.MOXXY_HOME;
});
afterEach(() => {
  process.env = orig;
});

describe('socketFor — platform-correct runner address', () => {
  it('uses a Windows NAMED PIPE for the unbound runner (not a .sock path)', () => {
    // A raw `C:\…\serve.sock` can't be bound on Windows → `moxxy serve` exits.
    expect(socketFor(UNBOUND_ID, 'win32')).toBe('\\\\.\\pipe\\moxxy-serve');
  });

  it('uses a distinct named pipe per workspace on Windows', () => {
    expect(socketFor('ws-1', 'win32')).toBe('\\\\.\\pipe\\moxxy-serve-ws-1');
  });

  it('sanitizes unsafe characters out of the Windows pipe name', () => {
    // Path separators / colons in a workspace id can't appear in a pipe name.
    expect(socketFor('a/b\\c:d', 'win32')).toBe('\\\\.\\pipe\\moxxy-serve-a_b_c_d');
  });

  it('honors MOXXY_RUNNER_SOCKET override for the unbound runner on Windows', () => {
    process.env.MOXXY_RUNNER_SOCKET = '\\\\.\\pipe\\custom';
    expect(socketFor(UNBOUND_ID, 'win32')).toBe('\\\\.\\pipe\\custom');
  });

  // The workspace layouts below are pinned under a short MOXXY_HOME: the test
  // preset's temp home is too deep on some hosts (macOS's /var/folders, a
  // Windows runner's AppData) for a workspace socket path to bind whole, and
  // there the runner rightly falls back to a short hashed address instead.
  it('keeps the ~/.moxxy/*.sock filesystem layout on POSIX', () => {
    expect(socketFor(UNBOUND_ID, 'linux')).toBe(path.join(homedir(), '.moxxy', 'serve.sock'));
  });

  it('honors MOXXY_HOME for both unbound and workspace POSIX sockets', () => {
    const relocated = path.join('/tmp', 'moxxy-relocated');
    process.env.MOXXY_HOME = relocated;

    expect(socketFor(UNBOUND_ID, 'linux')).toBe(path.join(relocated, 'serve.sock'));
    expect(socketFor('ws-1', 'darwin')).toBe(
      path.join(relocated, 'desktop', 'sockets', 'serve-ws-1.sock'),
    );
  });

  it('accepts a real UUID workspace id on POSIX', () => {
    const relocated = path.join('/tmp', 'moxxy-relocated');
    process.env.MOXXY_HOME = relocated;
    const id = '6b1f3c2a-0e4d-4a7b-9c1e-2f3a4b5c6d7e';
    expect(socketFor(id, 'linux')).toBe(path.join(relocated, 'desktop', 'sockets', `serve-${id}.sock`));
  });

  it('refuses a path-traversal / separator id on POSIX (no escaping the sockets dir)', () => {
    // The renderer is untrusted; a `/`, `\\`, or `..` in a bound id would write
    // a socket outside ~/.moxxy/desktop/sockets — reject it before the fs.
    expect(() => socketFor('../../etc/evil', 'linux')).toThrow(/unsafe workspace id/i);
    expect(() => socketFor('a/b', 'darwin')).toThrow(/unsafe workspace id/i);
    expect(() => socketFor('..', 'linux')).toThrow(/unsafe workspace id/i);
    expect(() => socketFor('with space', 'linux')).toThrow(/unsafe workspace id/i);
  });
});

describe('RunnerPool deferred startup', () => {
  it('runs preparation once and cannot spawn after shutdown wins the race', async () => {
    let releasePreparation: (() => void) | null = null;
    const beforeStart = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releasePreparation = resolve;
        }),
    );
    const pool = new RunnerPool({ beforeStart });

    const first = pool.getOrCreate('ws-delayed-a', null);
    const second = pool.getOrCreate('ws-delayed-b', null);
    const transient = pool.startTransient('task-delayed-a', null);
    await Promise.resolve();

    expect(beforeStart).toHaveBeenCalledTimes(1);
    expect(pool.list()).toEqual([]);

    const stopped = pool.stopAll();
    expect(releasePreparation).not.toBeNull();
    releasePreparation?.();

    await expect(first).rejects.toThrow(/stopped/i);
    await expect(second).rejects.toThrow(/stopped/i);
    await expect(transient).rejects.toThrow(/stopped/i);
    await stopped;
    expect(pool.list()).toEqual([]);
  });
});

describe('RunnerPool.attach (a channel bot runner)', () => {
  it('adds an attach-only entry on the given socket without taking the foreground', async () => {
    const pool = new RunnerPool();
    const socketPath = path.join(os.tmpdir(), `moxxy-pool-attach-${Date.now()}.sock`);

    const supervisor = await pool.attach('moxxy-channel-discord', socketPath);

    expect(pool.get('moxxy-channel-discord')).toBe(supervisor);
    expect(await pool.attach('moxxy-channel-discord', socketPath)).toBe(supervisor);
    expect(pool.activeWorkspaceId()).toBeNull();
    expect(supervisor.snapshot().phase.phase).not.toBe('spawning');
    await pool.stopAll();
  });
});
