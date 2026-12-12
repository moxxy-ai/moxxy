import { promises as fs } from 'node:fs';
import { findInstructionFiles } from './discover.js';

/** Starts the section in the system prompt; also how a request is recognised as already carrying it. */
export const PROJECT_INSTRUCTIONS_MARKER = '## Project instructions';

/** Codex's default `project_doc_max_bytes`. */
export const DEFAULT_INSTRUCTIONS_MAX_BYTES = 32 * 1024;

const INTRO =
  'The person keeps these instruction files for this project (AGENTS.md / CLAUDE.md). ' +
  'Follow them; a file listed later is nearer the working folder and wins over an earlier one.';

export interface ProjectInstructionsOptions {
  readonly userDir?: string;
  readonly maxBytes?: number;
}

export interface ProjectInstructions {
  /** The section for `cwd`'s system prompt, or undefined when there is no file. */
  read(cwd: string): Promise<string | undefined>;
}

interface CachedFile {
  readonly stamp: string;
  readonly text: string;
}

/**
 * Reads the instruction files for a working folder on every call, but keeps
 * each file's text until its size or modification time changes, so the
 * section stays byte-identical (and the prompt cache holds) until an edit.
 */
export function createProjectInstructions(opts: ProjectInstructionsOptions = {}): ProjectInstructions {
  const maxBytes = opts.maxBytes ?? DEFAULT_INSTRUCTIONS_MAX_BYTES;
  const cache = new Map<string, CachedFile>();

  const readFile = async (file: string): Promise<string | undefined> => {
    try {
      // One open handle for the stamp and the read, so the cached text belongs to that stamp.
      const handle = await fs.open(file, 'r');
      try {
        const stat = await handle.stat();
        const stamp = `${stat.size}:${stat.mtimeMs}`;
        const hit = cache.get(file);
        if (hit && hit.stamp === stamp) return hit.text;
        const text = (await handle.readFile('utf8')).trim();
        cache.set(file, { stamp, text });
        return text;
      } finally {
        await handle.close();
      }
    } catch {
      cache.delete(file);
      return undefined;
    }
  };

  return {
    async read(cwd) {
      const files = await findInstructionFiles(cwd, opts.userDir ? { userDir: opts.userDir } : {});
      const parts: string[] = [];
      let room = maxBytes;
      for (const file of files) {
        const text = await readFile(file);
        if (!text) continue;
        const bytes = Buffer.byteLength(text, 'utf8');
        if (bytes > room) {
          const cut = Buffer.from(text, 'utf8').subarray(0, room).toString('utf8').replace(/�+$/, '');
          parts.push(
            `### ${file}\n\n${cut}\n\n[Instructions cut at ${maxBytes} bytes: the rest of this file and any nearer file were not loaded.]`,
          );
          break;
        }
        room -= bytes;
        parts.push(`### ${file}\n\n${text}`);
      }
      if (parts.length === 0) return undefined;
      return `${PROJECT_INSTRUCTIONS_MARKER}\n\n${INTRO}\n\n${parts.join('\n\n')}`;
    },
  };
}
