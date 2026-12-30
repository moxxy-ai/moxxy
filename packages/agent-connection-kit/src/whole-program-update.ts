import { existsSync } from 'node:fs';
import { posix } from 'node:path';
import type { AgentCliSource, AgentCliUpdatePlan } from './cli-owner.js';

type RunPlan = Extract<AgentCliUpdatePlan, { readonly kind: 'run' }>;
type FileExists = (path: string) => boolean;

/** The command with which Homebrew or winget updates the whole program, or `undefined` when neither can. */
export function wholeProgramUpdate({ homebrew, winget }: AgentCliSource, platform: NodeJS.Platform, fileExists: FileExists = existsSync): RunPlan | undefined {
  if (platform === 'win32') return winget && wingetUpdate(winget.id);
  return homebrew && homebrewUpdate(homebrew, fileExists);
}

/** A computer can have two Homebrews, and each updates only its own programs. So the one that has this program is started by its full path. */
function homebrewUpdate({ prefix, name, cask }: NonNullable<AgentCliSource['homebrew']>, fileExists: FileExists): RunPlan | undefined {
  const brew = posix.join(prefix, 'bin', 'brew');
  if (!fileExists(brew)) return undefined;
  // A formula and a cask can have the same name.
  return { kind: 'run', command: brew, args: ['upgrade', cask ? '--cask' : '--formula', name] };
}

function wingetUpdate(id: string): RunPlan {
  return { kind: 'run', command: 'winget', args: [...wingetArgs('upgrade', id), '--silent', '--accept-package-agreements'] };
}

/** What winget is given to tell about a program. */
export function wingetShowArgs(id: string): ReadonlyArray<string> {
  return wingetArgs('show', id);
}

/** For exactly this program, and without a question nobody would see. */
function wingetArgs(request: 'show' | 'upgrade', id: string): ReadonlyArray<string> {
  return [request, '--id', id, '--exact', '--disable-interactivity', '--accept-source-agreements'];
}
