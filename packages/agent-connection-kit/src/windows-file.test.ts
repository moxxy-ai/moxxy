import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { windowsFileKind, windowsWinget } from './windows-file.js';

describe('winget', () => {
  let folder: string | undefined;
  afterEach(() => {
    vi.unstubAllEnvs();
    if (folder) removeDirSync(folder);
    folder = undefined;
  });

  it('is where Windows puts it for the person', () => {
    vi.stubEnv('PATH', '');
    vi.stubEnv('LOCALAPPDATA', 'C:\\Users\\Ada\\AppData\\Local');

    expect(windowsWinget()).toBe('C:\\Users\\Ada\\AppData\\Local\\Microsoft\\WindowsApps\\winget.exe');
  });

  it('is the one on PATH where someone installed it another way', () => {
    folder = mkdtempSync(path.join(tmpdir(), 'moxxy-winget-'));
    writeFileSync(path.join(folder, 'winget.exe'), '');
    vi.stubEnv('PATH', folder);

    expect(windowsWinget()).toBe(path.join(folder, 'winget.exe'));
  });
});

describe('a command found on Windows', () => {
  it.each([
    'C:\\Users\\Ada\\.local\\bin\\codex.exe',
    'C:\\tools\\codex.com',
    'C:\\tools\\CODEX.EXE',
    'C:/tools/codex.Com',
    'C:\\old.cmd\\codex.exe',
    'C:\\tools\\codex.cmd.exe',
    'codex.exe',
  ])('is a program that Windows starts itself: %s', (path) => {
    expect(windowsFileKind(path)).toBe('program');
  });

  it.each([
    'C:\\Users\\Ada\\AppData\\Roaming\\npm\\codex.cmd',
    'C:\\tools\\codex.bat',
    'C:\\tools\\codex.ps1',
    'C:\\tools\\CODEX.CMD',
    'C:/tools/codex.Ps1',
    'C:\\tools\\codex.exe.cmd',
    '\\\\server\\my tools\\codex.bat',
  ])('is a start script that only a shell runs: %s', (path) => {
    expect(windowsFileKind(path)).toBe('script');
  });

  it.each([
    'C:\\Users\\Ada\\AppData\\Roaming\\npm\\codex',
    'C:\\tools\\codex.js',
    'C:\\tools\\codex.exe.txt',
    'C:\\tools\\codex.exe1',
    'C:\\codex.exe\\codex',
    'C:/codex.cmd/codex',
    'C:\\tools\\exe',
    'C:\\tools\\codex.',
    'C:\\tools\\codex.cmd.',
    'C:\\tools\\codex.exe ',
    '',
  ])('is neither of the two: "%s"', (path) => {
    expect(windowsFileKind(path)).toBe('other');
  });
});
