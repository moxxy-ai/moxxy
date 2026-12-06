import type { MoxxyEvent } from './events.js';
import { asPluginId } from './ids.js';

/**
 * The folder a chat works in. It is the workspace folder (the session's `cwd`)
 * unless the person gives the chat a folder of its own, such as a copy of the
 * project for a benchmark. The choice is recorded in the event log as a
 * `plugin_event`, as auto-approve is, so every client of the conversation sees
 * one state and the choice survives compaction: a summary replaces what the
 * model reads of earlier steps, never these records.
 */
export const WORKING_DIRECTORY_PLUGIN_ID = asPluginId('@moxxy/working-directory');
export const WORKING_DIRECTORY_SUBTYPE = 'working_directory';

/**
 * The folder an event records: a path, null for "back to the workspace
 * folder", or undefined when the event records no such choice.
 */
export function workingDirectorySwitch(event: MoxxyEvent): string | null | undefined {
  if (event.type !== 'plugin_event') return undefined;
  if (event.pluginId !== WORKING_DIRECTORY_PLUGIN_ID || event.subtype !== WORKING_DIRECTORY_SUBTYPE) return undefined;
  const path = (event.payload as { path?: unknown } | null)?.path;
  if (path === null) return null;
  return typeof path === 'string' && path.length > 0 ? path : undefined;
}

/** The chat's own folder: the last recorded choice wins; null (the workspace folder) until one is made. */
export function workingDirectoryFromEvents(events: ReadonlyArray<MoxxyEvent>): string | null {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    const directory = event ? workingDirectorySwitch(event) : undefined;
    if (directory !== undefined) return directory;
  }
  return null;
}

/** The folder tools of a turn run in: the chat's own one, else the workspace folder. */
export function workingDirectoryOf(ctx: { readonly cwd: string; readonly workingDirectory?: string }): string {
  return ctx.workingDirectory ?? ctx.cwd;
}

/**
 * Where relative paths and commands run, for the instructions of every
 * request. Rebuilt for each request, so no summary can drop it.
 */
export function workingDirectoryNote(directory: string, workspace: string): string {
  const own = directory === workspace ? [] : [`This folder was chosen for this chat; the workspace folder is ${workspace}`];
  return [
    `Working directory: ${directory}`,
    ...own,
    'Relative paths, and commands without their own cwd, run in the working directory.',
  ].join('\n');
}
