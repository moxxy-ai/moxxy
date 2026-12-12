import { promises as fs } from 'node:fs';
import * as path from 'node:path';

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
 */
export async function findInstructionFiles(cwd: string, opts: FindInstructionFilesOptions = {}): Promise<string[]> {
  const files: string[] = [];
  if (opts.userDir) {
    const own = await firstInstructionFile(opts.userDir);
    if (own) files.push(own);
  }
  for (const dir of await foldersFromRoot(path.resolve(cwd))) {
    const file = await firstInstructionFile(dir);
    if (file) files.push(file);
  }
  return files;
}

async function firstInstructionFile(dir: string): Promise<string | undefined> {
  for (const name of INSTRUCTION_FILE_NAMES) {
    const file = path.join(dir, name);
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
  const chain: string[] = [];
  let dir = cwd;
  for (;;) {
    chain.unshift(dir);
    if (await exists(path.join(dir, '.git'))) return chain;
    const parent = path.dirname(dir);
    if (parent === dir) return [cwd];
    dir = parent;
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
