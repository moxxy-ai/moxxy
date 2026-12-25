import type { Readable } from 'node:stream';
import { readStandbyAssignment, STANDBY_OUTDATED_EXIT_CODE } from '@moxxy/runner';
import type { ParsedArgv } from '../argv.js';
import { trackLoadedFiles } from '../standby/loaded-files.js';
import { preloadPlugins } from '../standby/preload-plugins.js';
import { runServeCommand } from './serve.js';

export interface StandbyOptions {
  readonly input?: Readable;
  readonly serve?: (argv: ParsedArgv) => Promise<number>;
}

/**
 * `moxxy standby` - started by the desktop app, not by people. Loads the code a
 * chat needs, then waits on stdin to be told which chat it is and goes on as
 * `moxxy serve`. Until then it opens no session, reads no conversation and
 * starts no agent. The chat reads all settings itself, so they are never old.
 */
export async function runStandbyCommand(argv: ParsedArgv, options: StandbyOptions = {}): Promise<number> {
  const { input = process.stdin, serve = runServeCommand } = options;
  const files = trackLoadedFiles(process.argv[1] ? [process.argv[1]] : []);
  const assigned = readStandbyAssignment(input);
  // Not awaited: a chat that arrives early goes on at once and shares the loads under way.
  const plugins = preloadPlugins();

  const chat = await assigned;
  files.stop();
  // The app is gone, and this process goes with it.
  if (!chat) return 0;
  if (files.changed()) return STANDBY_OUTDATED_EXIT_CODE;

  Object.assign(process.env, chat.env);
  if (chat.cwd) process.chdir(chat.cwd);
  // Only now are the settings of its folder known. If they do not fit, the app starts the chat normally.
  if (!(await plugins.handOver(process.cwd()))) return 1;
  process.title = 'moxxy serve';
  return serve({ ...argv, command: 'serve' });
}
