import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentCliSource } from './cli-owner.js';
import { wholeProgramUpdate, wingetShowArgs } from './whole-program-update.js';

afterEach(() => void vi.unstubAllEnvs());

const FORMULA: AgentCliSource = { origin: 'homebrew', homebrew: { prefix: '/opt/homebrew', name: 'codex', cask: false } };
const CASK: AgentCliSource = { origin: 'homebrew', homebrew: { prefix: '/usr/local', name: 'claude-code', cask: true } };
const WINGET: AgentCliSource = { origin: 'winget', winget: { id: 'Anthropic.ClaudeCode' } };

describe('a program from Homebrew', () => {
  it.each(['darwin', 'linux'] as const)('is updated as a formula when it is one, on %s', (platform) => {
    expect(wholeProgramUpdate(FORMULA, platform)).toEqual({
      kind: 'run',
      command: '/opt/homebrew/bin/brew',
      args: ['upgrade', '--formula', 'codex'],
    });
  });

  it('is updated as a cask when it is one', () => {
    expect(wholeProgramUpdate(CASK, 'darwin')).toEqual({
      kind: 'run',
      command: '/usr/local/bin/brew',
      args: ['upgrade', '--cask', 'claude-code'],
    });
  });

  it('is left alone on Windows', () => {
    expect(wholeProgramUpdate(FORMULA, 'win32')).toBeUndefined();
  });
});

describe('a program from winget', () => {
  it('is updated by its exact id, without a question, by the winget of Windows and not a file called so in a project', () => {
    vi.stubEnv('LOCALAPPDATA', 'D:\\Kim\\Local');
    expect(wholeProgramUpdate(WINGET, 'win32')).toEqual({
      kind: 'run',
      command: 'D:\\Kim\\Local\\Microsoft\\WindowsApps\\winget.exe',
      args: [
        'upgrade', '--id', 'Anthropic.ClaudeCode', '--exact', '--disable-interactivity', '--accept-source-agreements',
        '--silent', '--accept-package-agreements',
      ],
    });
  });

  it.each(['darwin', 'linux'] as const)('is left alone on %s', (platform) => {
    expect(wholeProgramUpdate(WINGET, platform)).toBeUndefined();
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
    for (const platform of ['darwin', 'linux', 'win32'] as const) expect(wholeProgramUpdate(source, platform)).toBeUndefined();
  });
});
