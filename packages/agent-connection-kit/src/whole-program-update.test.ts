import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import type { AgentCliSource } from './cli-owner.js';
import { wholeProgramUpdate, wingetShowArgs } from './whole-program-update.js';

const FORMULA: AgentCliSource = { origin: 'homebrew', homebrew: { prefix: '/opt/homebrew', name: 'codex', cask: false } };
const CASK: AgentCliSource = { origin: 'homebrew', homebrew: { prefix: '/usr/local', name: 'claude-code', cask: true } };
const WINGET: AgentCliSource = { origin: 'winget', winget: { id: 'Anthropic.ClaudeCode' } };

const everything = (): boolean => true;
const nothing = (): boolean => false;
const only = (file: string) => (path: string): boolean => path === file;

describe('a program from Homebrew', () => {
  it.each(['darwin', 'linux'] as const)('is updated as a formula when it is one, on %s', (platform) => {
    expect(wholeProgramUpdate(FORMULA, platform, only('/opt/homebrew/bin/brew'))).toEqual({
      kind: 'run',
      command: '/opt/homebrew/bin/brew',
      args: ['upgrade', '--formula', 'codex'],
    });
  });

  it('is updated as a cask when it is one', () => {
    expect(wholeProgramUpdate(CASK, 'darwin', only('/usr/local/bin/brew'))).toEqual({
      kind: 'run',
      command: '/usr/local/bin/brew',
      args: ['upgrade', '--cask', 'claude-code'],
    });
  });

  it('is left alone when only another Homebrew is there', () => {
    expect(wholeProgramUpdate(FORMULA, 'darwin', only('/usr/local/bin/brew'))).toBeUndefined();
  });

  it('is left alone on Windows', () => {
    expect(wholeProgramUpdate(FORMULA, 'win32', everything)).toBeUndefined();
  });
});

describe.skipIf(process.platform === 'win32')('the Homebrew on the disk', () => {
  const base = mkdtempSync(join(tmpdir(), 'two homebrews '));
  afterAll(() => removeDirSync(base));

  function homebrew(name: string): { readonly brew: string; readonly source: AgentCliSource } {
    const prefix = join(base, name);
    mkdirSync(join(prefix, 'bin'), { recursive: true });
    return { brew: join(prefix, 'bin/brew'), source: { origin: 'homebrew', homebrew: { prefix, name: 'codex', cask: false } } };
  }

  it('is started when it is a file', () => {
    const { brew, source } = homebrew('file');
    writeFileSync(brew, '');
    expect(wholeProgramUpdate(source, 'darwin')).toMatchObject({ command: brew });
  });

  it('is started from its own folder when it is a link, as on a Mac with Intel', () => {
    const { brew, source } = homebrew('link');
    writeFileSync(join(base, 'link/brew.sh'), '');
    symlinkSync('../brew.sh', brew);
    expect(wholeProgramUpdate(source, 'darwin')).toMatchObject({ command: brew });
  });

  it('is not started when it is gone or its link leads to nothing', () => {
    expect(wholeProgramUpdate(homebrew('gone').source, 'darwin')).toBeUndefined();
    const { brew, source } = homebrew('broken');
    symlinkSync('../nowhere', brew);
    expect(wholeProgramUpdate(source, 'darwin')).toBeUndefined();
  });
});

describe('a program from winget', () => {
  it('is updated by its exact id, without a question, wherever winget is', () => {
    expect(wholeProgramUpdate(WINGET, 'win32', nothing)).toEqual({
      kind: 'run',
      command: 'winget',
      args: [
        'upgrade', '--id', 'Anthropic.ClaudeCode', '--exact', '--disable-interactivity', '--accept-source-agreements',
        '--silent', '--accept-package-agreements',
      ],
    });
  });

  it.each(['darwin', 'linux'] as const)('is left alone on %s', (platform) => {
    expect(wholeProgramUpdate(WINGET, platform, everything)).toBeUndefined();
  });

  it('can be asked about by its exact id, without a question', () => {
    expect(wingetShowArgs('Anthropic.ClaudeCode')).toEqual([
      'show', '--id', 'Anthropic.ClaudeCode', '--exact', '--disable-interactivity', '--accept-source-agreements',
    ]);
  });
});

describe('a program from anywhere else', () => {
  const sources: ReadonlyArray<AgentCliSource> = [
    { origin: 'npm', npmPrefix: '/opt/homebrew', package: '@openai/codex' },
    { origin: 'installer' },
    { origin: 'unknown' },
    { origin: 'homebrew' },
    { origin: 'winget' },
  ];

  it.each(sources)('is left alone on every platform: $origin', (source) => {
    for (const platform of ['darwin', 'linux', 'win32'] as const) expect(wholeProgramUpdate(source, platform, everything)).toBeUndefined();
  });
});
