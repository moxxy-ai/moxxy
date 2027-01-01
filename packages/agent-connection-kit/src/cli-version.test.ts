/** Reading and ordering the versions vendor agent CLIs print. */
import { EventEmitter } from 'node:events';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { askCliVersion, compareVersions, parseVersion } from './cli-version.js';

/** What the system refuses a start with, as Node reports it; a test cannot use up a computer's processes. */
const system = vi.hoisted(() => ({ refuses: undefined as string | undefined }));
vi.mock('@moxxy/sdk/server', async (original) => {
  const real = await original<typeof import('@moxxy/sdk/server')>();
  const refused = (code: string) => {
    const child = new EventEmitter();
    setImmediate(() => child.emit('error', Object.assign(new Error(`spawn ${code}`), { code })));
    return child as ReturnType<typeof real.spawnExecutableTarget>;
  };
  return { ...real, spawnExecutableTarget: (...args: Parameters<typeof real.spawnExecutableTarget>) => (system.refuses ? refused(system.refuses) : real.spawnExecutableTarget(...args)) };
});

describe('reading a version', () => {
  it('finds the version in what each CLI prints', () => {
    expect(parseVersion('2.1.296 (Claude Code)\n')).toBe('2.1.296');
    expect(parseVersion('codex-cli 0.155.1')).toBe('0.155.1');
    expect(parseVersion('1.18.35')).toBe('1.18.35');
    expect(parseVersion('2.0.0-beta.3')).toBe('2.0.0-beta.3');
    expect(parseVersion('no version here')).toBeNull();
  });

  it('reads a long line of digits in time linear in its length', () => {
    const started = performance.now();
    expect(parseVersion('1'.repeat(100_000))).toBeNull();
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('orders versions by their numbers, a pre-release before its release', () => {
    expect(compareVersions('2.1.296', '2.1.30')).toBeGreaterThan(0);
    expect(compareVersions('0.155.1', '0.161.0')).toBeLessThan(0);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('2.0.0-beta.3', '2.0.0')).toBeLessThan(0);
  });
});

describe('asking a CLI its version when the system does not start it', () => {
  afterEach(() => void (system.refuses = undefined));

  it.each([
    ['ENOENT', true],
    ['EACCES', true],
    ['EMFILE', false],
    ['EAGAIN', false],
  ])('%s: the CLI itself does not work: %s', async (code, failed) => {
    system.refuses = code;

    expect(await askCliVersion({ kind: 'direct', command: '/tools/agent' })).toEqual({ version: null, failed });
  });
});

describe.skipIf(process.platform === 'win32')('asking a CLI its version', () => {
  let folder: string | undefined;
  afterEach(() => {
    if (folder) removeDirSync(folder);
    folder = undefined;
  });

  function ask(content: string, mode = 0o755) {
    folder = mkdtempSync(path.join(tmpdir(), 'moxxy-cli-version-'));
    const command = path.join(folder, 'agent');
    writeFileSync(command, content, { mode });
    return askCliVersion({ kind: 'direct', command });
  }

  it.each([
    ['ends with an error', '#!/bin/sh\nexit 1\n', 0o755],
    ['needs a program that is not there', '#!/nowhere/node\n', 0o755],
    ['may not be started', '#!/bin/sh\necho 1.2.3\n', 0o644],
  ])('says that one failed when it %s', async (_why, content, mode) => {
    expect(await ask(content, mode)).toEqual({ version: null, failed: true });
  });

  it('does not say so of one that runs and gives no version', async () => {
    expect(await ask('#!/bin/sh\necho ready\n')).toEqual({ version: null, failed: false });
  });
});
