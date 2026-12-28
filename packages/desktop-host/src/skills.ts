/**
 * Skill file CRUD against the user skills directory
 * (`~/.moxxy/skills/*.md` and `~/.moxxy/skills/<name>/SKILL.md`), and the
 * read-only listing of the other folders the runner's loader reads. The runner
 * reads the folders again before each turn, so a change counts from the next message.
 */

import { existsSync, mkdirSync, statSync } from 'node:fs';
import { readFile, readdir, rm, unlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { leadsInto, moxxyHome, projectFolder, writeFileAtomic } from '@moxxy/sdk/server';
import { parseFrontmatterFile, skillFrontmatterSchema } from '@moxxy/sdk';
import type { SkillFile, SkillSource } from '@moxxy/desktop-ipc-contract';

const FOLDER_SKILL_FILE = 'SKILL.md';

/** Read what the gallery shows for one skill file: its `description`, and —
 *  when the runner's loader would drop the file — the reason, so a skill that
 *  cannot load is listed with its problem instead of silently missing. Also the
 *  name the skill gives itself, which the loader keeps one copy of. A skill of
 *  `project` is one only while it lies in that project. */
async function inspectSkill(file: string, project?: string): Promise<Pick<SkillFile, 'description' | 'problem'> & { ownName?: string }> {
  if (project && !(await leadsInto(project, file))) {
    return { problem: 'This is a link to a place outside the workspace, so Moxxy does not load it.' };
  }
  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch {
    return { problem: 'The file cannot be read.' };
  }
  const { frontmatter } = parseFrontmatterFile(raw);
  const description = typeof frontmatter.description === 'string' ? frontmatter.description.trim() : undefined;
  const ownName = typeof frontmatter.name === 'string' && frontmatter.name.trim() ? frontmatter.name.trim() : undefined;
  const parsed = skillFrontmatterSchema.safeParse(frontmatter);
  const problem = parsed.success ? undefined : describeIssues(parsed.error.issues);
  return { ...(description ? { description } : {}), ...(problem ? { problem } : {}), ...(ownName ? { ownName } : {}) };
}

function describeIssues(issues: ReadonlyArray<{ path: ReadonlyArray<string | number>; message: string }>): string {
  return issues.map((issue) => `${issue.path.join('.') || 'frontmatter'}: ${issue.message}`).join('; ');
}

/** Resolved at call time so tests can mock the home dir. Routes through
 *  moxxyHome() so $MOXXY_HOME relocates skills consistently with the runner's
 *  own skill loader (which also reads moxxyHome()/skills). */
function skillsDir(): string {
  return path.join(moxxyHome(), 'skills');
}

/** Where a skill file is read from: the active workspace's folders and/or another agent's folder. */
export interface SkillLocation {
  readonly source?: SkillSource;
  readonly workspaceCwd?: string;
}

/** What the Skills view lists, and from where. */
export interface SkillListOptions {
  /** The active workspace: its own skill folders are listed too, read-only. */
  readonly workspaceCwd?: string;
  /** Also list `~/.claude/skills` and `~/.agents/skills` (config `skills.includeHomeFolders`). */
  readonly includeHomeFolders?: boolean;
}

/** One listed file, with the name the loader dedupes on. */
interface ListedSkill {
  readonly file: SkillFile;
  readonly key: string;
}

/** Flat `<name>.md` files plus folder skills (`<name>/SKILL.md`, the layout
 *  `npx skills` and Claude Code use) — the same files the runner's loader reads.
 *  Other `.md` files inside a skill folder are its references, not skills.
 *  The workspace's own skills come first, read-only. A name saved in several
 *  folders is listed once: the copy the loader keeps. */
export async function listSkills({ workspaceCwd, includeHomeFolders = false }: SkillListOptions = {}): Promise<SkillFile[]> {
  ensureDir();
  const project = workspaceCwd ? await projectFolder(workspaceCwd) : undefined;
  // Listed workspace first, then global; `rank` is the loader's order, where a
  // later copy of a name replaces an earlier one.
  const folders = await Promise.all([
    ...(workspaceCwd
      ? [
          { rank: 5, skills: listDir(skillsDirAt({ workspaceCwd }), { editable: false, scope: 'workspace' }, { flatFiles: true, project }) },
          { rank: 3, skills: listDir(skillsDirAt({ source: 'claude', workspaceCwd }), { editable: false, scope: 'workspace', source: 'claude' }, { project }) },
          { rank: 4, skills: listDir(skillsDirAt({ source: 'agents', workspaceCwd }), { editable: false, scope: 'workspace', source: 'agents' }, { project }) },
        ]
      : []),
    { rank: 2, skills: listDir(skillsDir(), { editable: true }, { flatFiles: true }) },
    ...(includeHomeFolders
      ? [
          { rank: 0, skills: listDir(skillsDirAt({ source: 'claude' }), { editable: false, source: 'claude' }) },
          { rank: 1, skills: listDir(skillsDirAt({ source: 'agents' }), { editable: false, source: 'agents' }) },
        ]
      : []),
  ].map(async ({ rank, skills }) => ({ rank, skills: await skills })));
  const kept = new Map<string, ListedSkill>();
  for (const { skills } of [...folders].sort((a, b) => a.rank - b.rank)) {
    for (const skill of skills) {
      const held = kept.get(skill.key);
      // The loader skips a file it cannot read, so a broken copy never hides one that loads.
      if (!held || !skill.file.problem || held.file.problem) kept.set(skill.key, skill);
    }
  }
  return folders.flatMap(({ skills }) => skills.filter((skill) => kept.get(skill.key) === skill).map((skill) => skill.file));
}

/** The folder a location names: `.moxxy/skills`, `.claude/skills` or `.agents/skills`, in the workspace or the home. */
function skillsDirAt({ source, workspaceCwd }: SkillLocation): string {
  if (!source) return workspaceCwd ? path.join(workspaceCwd, '.moxxy', 'skills') : skillsDir();
  return path.join(workspaceCwd ?? os.homedir(), source === 'claude' ? '.claude' : '.agents', 'skills');
}

/** A file, or a link to one: the runner's loader follows links too. */
const isFile = (entry: import('node:fs').Dirent, dir: string): boolean =>
  entry.isFile() || (entry.isSymbolicLink() && (statSync(path.join(dir, entry.name), { throwIfNoEntry: false })?.isFile() ?? false));

/** One folder's skills; flat `.md` files only where Moxxy's own loader reads them (`.moxxy/skills`). */
async function listDir(
  dir: string,
  meta: Omit<SkillFile, 'name'>,
  { flatFiles = false, project }: { readonly flatFiles?: boolean; readonly project?: string | undefined } = {},
): Promise<ListedSkill[]> {
  let entries: import('node:fs').Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const names: string[] = [];
  for (const entry of entries) {
    // Skip AppleDouble metadata just as the runner does.
    if (flatFiles && !entry.name.startsWith('._') && entry.name.endsWith('.md') && isFile(entry, dir)) {
      names.push(entry.name);
    } else if ((entry.isDirectory() || entry.isSymbolicLink()) && existsSync(path.join(dir, entry.name, FOLDER_SKILL_FILE))) {
      names.push(`${entry.name}/${FOLDER_SKILL_FILE}`);
    }
  }
  names.sort();
  return Promise.all(names.map(async (name) => {
    const { ownName, ...seen } = await inspectSkill(path.join(dir, name), project);
    return { file: { name, ...meta, ...seen }, key: ownName ?? (skillFolder(name) ?? name.replace(/\.md$/, '')) };
  }));
}

export async function readSkill(name: string, where: SkillLocation = {}): Promise<string> {
  assertSafeName(name);
  if (where.source && !skillFolder(name)) throw new Error(`invalid skill name: ${name}`);
  return readFile(path.join(skillsDirAt(where), name), 'utf8');
}

export async function writeSkill(name: string, body: string): Promise<void> {
  assertSafeName(name);
  // writeFileAtomic mkdirs the target's dir, so a separate ensureDir() is
  // redundant — and the tmp+rename means a crash mid-write can't truncate an
  // existing skill file.
  await writeFileAtomic(skillPath(name), body);
}

export async function deleteSkill(name: string): Promise<void> {
  assertSafeName(name);
  const folder = skillFolder(name);
  if (folder) {
    // A folder skill is the whole folder — its reference files go with it.
    await rm(path.join(skillsDir(), folder), { recursive: true, force: true });
    return;
  }
  try {
    await unlink(skillPath(name));
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    if (err.code !== 'ENOENT') throw err;
  }
}

function skillPath(name: string): string {
  const folder = skillFolder(name);
  return folder ? path.join(skillsDir(), folder, FOLDER_SKILL_FILE) : path.join(skillsDir(), name);
}

/** The folder of a `<folder>/SKILL.md` name, or undefined for a flat file. */
function skillFolder(name: string): string | undefined {
  const parts = name.split('/');
  return parts.length === 2 && parts[1] === FOLDER_SKILL_FILE ? parts[0] : undefined;
}

function assertSafeName(name: string): void {
  // Reject `\` explicitly — a bare `path.basename` check can't catch it on a
  // POSIX host (it isn't a separator there), so `sub\evil.md` would land in a
  // subdir once the file reaches a Windows box. `/` is allowed only as the one
  // separator of a folder skill (`<folder>/SKILL.md`). `..` blocks traversal
  // and the `.md` suffix keeps the keyspace to skill files.
  const folder = skillFolder(name);
  const base = folder ?? name;
  if (
    base.length === 0 ||
    base.includes('/') ||
    name.includes('\\') ||
    name.includes('..') ||
    !name.endsWith('.md')
  ) {
    throw new Error(`invalid skill name: ${name}`);
  }
}

function ensureDir(): void {
  const dir = skillsDir();
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}
