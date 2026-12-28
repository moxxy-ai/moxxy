import { lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { terminalSafeText } from './terminal-text.js';

/** A path as the person reads it: from the workspace when it is written inside it. */
export function displayPath(candidate: string, workspace: string): string {
  if (!path.isAbsolute(candidate)) return terminalSafeText(candidate, 240);
  return terminalSafeText(relativeInside(candidate, workspace) ?? candidate, 240);
}

/** Whether the place lies in the workspace once every link is followed. One that cannot be followed counts as outside. */
export function leadsInside(candidate: string, workspace: string): boolean {
  try {
    const place = realpathSync.native(path.resolve(workspace, candidate));
    return relativeInside(place, realpathSync.native(workspace)) !== null;
  } catch {
    return false;
  }
}

/** The same for a file about to be written: a new one lands where its nearest existing folder leads. */
export function landsInside(file: string, workspace: string): boolean {
  try {
    let place = path.resolve(workspace, file);
    while (!lstatSync(place, { throwIfNoEntry: false }) && path.dirname(place) !== place) place = path.dirname(place);
    return leadsInside(place, workspace);
  } catch {
    return false;
  }
}

/** The path as seen from the workspace (`.` for its root), or null when it lies outside. */
function relativeInside(candidate: string, workspace: string): string | null {
  const relative = path.relative(workspace, path.resolve(workspace, candidate));
  // An absolute answer is another drive on Windows.
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null;
  return relative || '.';
}
