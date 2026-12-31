import { win32 } from 'node:path';
import { findExecutable, type ExecutableSearchOptions } from './process-invocation.js';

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

/**
 * A program the person installed, such as ffmpeg, for a start without a shell. On Windows it is the one on PATH; when there is
 * none, a path where nothing is, so the start fails as it does for any program that is missing.
 */
export function installedProgram(name: string, search: ExecutableSearchOptions = {}): string {
  if ((search.platform ?? process.platform) !== 'win32' || /[\\/]/.test(name)) return name;
  return findExecutable(`${name}.exe`, search.extraPaths ?? [], search) ?? inWindows('System32', `${name}.exe`);
}
