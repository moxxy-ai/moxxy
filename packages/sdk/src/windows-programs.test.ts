import { afterEach, describe, expect, it, vi } from 'vitest';
import { windowsExplorer, windowsPowerShell, windowsTaskkill } from './windows-programs.js';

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
