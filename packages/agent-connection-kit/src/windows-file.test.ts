import { describe, expect, it } from 'vitest';
import { windowsFileKind } from './windows-file.js';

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
