import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installedProgram, windowsExplorer, windowsPowerShell, windowsTaskkill } from './windows-programs.js';

afterEach(() => void vi.unstubAllEnvs());

describe('a program of Windows', () => {
  it('is started by its whole path, wherever Windows is', () => {
    vi.stubEnv('SystemRoot', 'D:\\Windows');

    expect(windowsPowerShell()).toBe('D:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    expect(windowsTaskkill()).toBe('D:\\Windows\\System32\\taskkill.exe');
    expect(windowsExplorer()).toBe('D:\\Windows\\explorer.exe');
  });

  it('is looked for in the usual folder when Windows does not say where it is', () => {
    vi.stubEnv('SystemRoot', undefined);

    expect(windowsTaskkill()).toBe('C:\\Windows\\System32\\taskkill.exe');
  });
});

describe('a program the person installed', () => {
  it('is started on Windows by its whole path from PATH', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'moxxy-programs-'));
    try {
      writeFileSync(path.join(dir, 'ffmpeg.exe'), '');

      expect(installedProgram('ffmpeg', { platform: 'win32', pathEnv: dir })).toBe(path.join(dir, 'ffmpeg.exe'));
    } finally {
      removeDirSync(dir);
    }
  });

  it('gets a path where nothing is when Windows does not have it: by its bare name a file of the project would run', () => {
    vi.stubEnv('SystemRoot', 'D:\\Windows');

    expect(installedProgram('ffmpeg', { platform: 'win32', pathEnv: '' })).toBe('D:\\Windows\\System32\\ffmpeg.exe');
  });

  it('is left as it is when it is a path, and off Windows', () => {
    expect(installedProgram('D:\\tools\\ffmpeg.exe', { platform: 'win32', pathEnv: '' })).toBe('D:\\tools\\ffmpeg.exe');
    expect(installedProgram('ffmpeg', { platform: 'linux', pathEnv: '' })).toBe('ffmpeg');
  });
});
