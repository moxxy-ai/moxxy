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
  const folders = [await repositoryRoot(cwd), path.resolve(cwd)];
  return folders.find((folder) => folder !== undefined && !isInsideFolder(folder, os.homedir()));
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

async function exists(file: string): Promise<boolean> {
  try {
    await fs.stat(file);
    return true;
  } catch {
    return false;
  }
}
