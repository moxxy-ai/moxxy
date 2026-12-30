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

/** Windows' own PowerShell. By its bare name Windows takes a file called so in the folder a program works in first, such as a project's. */
export function windowsPowerShell(): string {
  return win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}
