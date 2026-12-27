import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { isInsideFolder, leadsInto, projectFolder, repositoryRoot } from '@moxxy/sdk/server';

/** Checked in this order in every folder; the first non-empty one is used (Codex's rule, CLAUDE.md as fallback). */
export const INSTRUCTION_FILE_NAMES = ['AGENTS.override.md', 'AGENTS.md', 'CLAUDE.md'] as const;

export interface FindInstructionFilesOptions {
  /** Folder of the person's own file for every project (`~/.moxxy`). */
  readonly userDir?: string;
}

/**
 * The instruction files a native-harness turn reads, in prompt order: the
 * user-level file, then one file per folder from the repository root down to
 * `cwd`, nearest last so it overrides. Outside a repository only `cwd` counts.
 * A file of the project can be a link inside that project; one that leads out
 * of it is passed over. The person's own file can lead anywhere.
 */
export async function findInstructionFiles(cwd: string, opts: FindInstructionFilesOptions = {}): Promise<string[]> {
  const files: string[] = [];
  if (opts.userDir) {
    const own = await firstInstructionFile(opts.userDir);
    if (own) files.push(own);
  }
  const project = await projectFolder(cwd);
  for (const dir of await foldersFromRoot(path.resolve(cwd))) {
    const file = await firstInstructionFile(dir, project && isInsideFolder(project, dir) ? project : undefined);
    if (file) files.push(file);
  }
  return files;
}

/** The file `dir` gives; with `within`, only one that really lies in that project. */
async function firstInstructionFile(dir: string, within?: string): Promise<string | undefined> {
  for (const name of INSTRUCTION_FILE_NAMES) {
    const file = path.join(dir, name);
    if (within && !(await leadsInto(within, file))) continue;
    if (await hasText(file)) return file;
  }
  return undefined;
}

async function hasText(file: string): Promise<boolean> {
  try {
    // One open handle for the check and the read, so the file checked is the file read.
    const handle = await fs.open(file, 'r');
    try {
      if (!(await handle.stat()).isFile()) return false;
      return (await handle.readFile('utf8')).trim().length > 0;
    } finally {
      await handle.close();
    }
  } catch {
    return false;
  }
}

/** `cwd` and its parents up to the repository root, root first; only `cwd` when no root is found. */
async function foldersFromRoot(cwd: string): Promise<string[]> {
  const root = (await repositoryRoot(cwd)) ?? cwd;
  const chain: string[] = [];
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    chain.unshift(dir);
    if (dir === root) return chain;
  }
}
