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

/**
 * winget by its whole path, so that no file called so in a project is started. Windows puts it there for each person, as a
 * file Node cannot look at, only start.
 */
export function windowsWinget(): string {
  const local = process.env.LOCALAPPDATA ?? win32.join(homedir(), 'AppData', 'Local');
  return win32.join(local, 'Microsoft', 'WindowsApps', 'winget.exe');
}
