import { win32 } from 'node:path';

/*
 * Programs of Windows by their whole path. By its bare name Windows takes a file called so in the folder a program works in
 * first, such as a project's.
 */

const inWindows = (...file: ReadonlyArray<string>): string => win32.join(process.env.SystemRoot ?? 'C:\\Windows', ...file);

export const windowsPowerShell = (): string => inWindows('System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

/** Ends a process, with `/T` everything it started too. */
export const windowsTaskkill = (): string => inWindows('System32', 'taskkill.exe');

/** Opens an address in the person's browser. */
export const windowsExplorer = (): string => inWindows('explorer.exe');
