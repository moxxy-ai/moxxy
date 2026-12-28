/**
 * The skills OpenCode reads itself, found the way it finds them
 * (opencode.ai/docs/skills). OpenCode announces them over ACP, but only after
 * it opened the session, and by then it has read the instructions of Moxxy's
 * MCP server, where the Moxxy skills are listed. So for that list the names
 * come from the same folders. A private OpenCode server cannot be asked
 * instead: `GET /api/skill` answers before it has read them all (2.6.7).
 */
import { readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

/** Reads the names of the skills the agent has itself, for a conversation in `cwd`. */
export type ReadAgentSkillNames = (opts: { readonly cwd: string }) => Promise<ReadonlyArray<string>>;

const SKILL_FILE = 'SKILL.md';
const MARKDOWN = '.md';
/** OpenCode stops searching six folders below a source. */
const MAX_DEPTH = 6;
const PROJECT_FOLDERS = ['.claude', '.agents', '.opencode'];

export function readOpenCodeSkillNames({ home = homedir() }: { readonly home?: string } = {}): ReadAgentSkillNames {
  return async ({ cwd }) => {
    const config = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
    const sources = new Set([
      path.join(home, '.claude', 'skills'),
      path.join(home, '.agents', 'skills'),
      path.join(config, 'opencode', 'skills'),
      ...withParents(cwd).flatMap((dir) => PROJECT_FOLDERS.map((folder) => path.join(dir, folder, 'skills'))),
    ]);
    return [...new Set((await Promise.all([...sources].map((dir) => skillsIn(dir)))).flat())];
  };
}

/** A skill is named by its path: the folder its SKILL.md is in, or a Markdown file at the top of the source. */
async function skillsIn(dir: string, depth = 0): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  if (depth > 0 && entries.some((entry) => entry.name === SKILL_FILE)) return [path.basename(dir)];
  const files = depth === 0 ? entries.filter((entry) => !entry.isDirectory() && !entry.name.startsWith('.') && entry.name.endsWith(MARKDOWN)) : [];
  // A link counts as a folder here: read as one, a linked file is simply empty.
  const folders = entries.filter((entry) => (entry.isDirectory() || entry.isSymbolicLink()) && !entry.name.startsWith('.') && entry.name !== 'node_modules');
  const below = depth === MAX_DEPTH ? [] : await Promise.all(folders.map((entry) => skillsIn(path.join(dir, entry.name), depth + 1)));
  return [...files.map((entry) => path.basename(entry.name, MARKDOWN)), ...below.flat()];
}

function withParents(dir: string): string[] {
  const parent = path.dirname(dir);
  return parent === dir ? [dir] : [dir, ...withParents(parent)];
}
