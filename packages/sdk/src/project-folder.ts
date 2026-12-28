import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/** The repository `cwd` is in: the nearest folder, from `cwd` up, that has a `.git`. Nothing outside a repository. */
export async function repositoryRoot(cwd: string): Promise<string | undefined> {
  let dir = path.resolve(cwd);
  for (;;) {
    if (await exists(path.join(dir, '.git'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/**
 * The folder of the project a chat in `cwd` works on: its repository, or `cwd`
 * itself outside one. Never the home folder or one above it, where the person's
 * own files are, not a project's: nothing for a chat that works there.
 */
export async function projectFolder(cwd: string): Promise<string | undefined> {
  for (const folder of [await repositoryRoot(cwd), path.resolve(cwd)]) {
    if (folder !== undefined && !(await holdsHome(folder))) return folder;
  }
  return undefined;
}

/** By the paths alone, and with links followed: either may be opened through one. */
async function holdsHome(folder: string): Promise<boolean> {
  const home = os.homedir();
  return isInsideFolder(folder, home) || leadsInto(folder, home);
}

/** Whether `target` is `folder` or lies under it, by the paths alone. */
export function isInsideFolder(folder: string, target: string): boolean {
  const relative = path.relative(folder, target);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/** Whether `target` really lies in `folder`, with every link followed. Not for a path that leads nowhere. */
export async function leadsInto(folder: string, target: string): Promise<boolean> {
  try {
    return isInsideFolder(await fs.realpath(folder), await fs.realpath(target));
  } catch {
    return false;
  }
}

/**
 * Whether `target` lies under `folder` by its path and really is there too, with
 * every link followed. One that does not exist yet goes by the nearest folder
 * above it that does, which is where it would be made.
 */
export async function staysInFolder(folder: string, target: string): Promise<boolean> {
  if (!isInsideFolder(folder, target)) return false;
  const top = path.resolve(folder);
  let there = path.resolve(target);
  while (there !== top && !(await isThere(there))) there = path.dirname(there);
  return leadsInto(top, there);
}

/** A link counts as itself, also one that leads nowhere. */
async function isThere(file: string): Promise<boolean> {
  return fs.lstat(file).then(() => true, () => false);
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.stat(file);
    return true;
  } catch {
    return false;
  }
}
