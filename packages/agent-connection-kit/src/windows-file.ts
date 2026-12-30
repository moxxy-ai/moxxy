import { homedir } from 'node:os';
import { win32 } from 'node:path';

/** Whether a command found on Windows is a program that Windows starts itself, a start script that only a shell runs, or neither. */
export function windowsFileKind(path: string): 'program' | 'script' | 'other' {
  switch (win32.extname(path).toLowerCase()) {
    case '.exe':
    case '.com':
      return 'program';
    case '.cmd':
    case '.bat':
    case '.ps1':
      return 'script';
    default:
      return 'other';
  }
}

/*
 * Programs of Windows by their whole path. By its bare name Windows takes a file called so in the folder a program works in
 * first, such as a project's.
 */

const system32 = (...file: ReadonlyArray<string>): string => win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', ...file);

export const windowsPowerShell = (): string => system32('WindowsPowerShell', 'v1.0', 'powershell.exe');

export const windowsTaskkill = (): string => system32('taskkill.exe');

/** Windows puts winget there for each person. Node cannot look at such a file, only start it. */
export function windowsWinget(): string {
  const local = process.env.LOCALAPPDATA ?? win32.join(homedir(), 'AppData', 'Local');
  return win32.join(local, 'Microsoft', 'WindowsApps', 'winget.exe');
}
