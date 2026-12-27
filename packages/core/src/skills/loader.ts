import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { moxxyPath } from '@moxxy/sdk/server';
import { skillFrontmatterSchema, asSkillId, type SharedSkillFolder, type Skill, type SkillScope } from '@moxxy/sdk';
import { parseSkillFile } from './parse.js';
import type { Logger } from '../logger.js';
import { mapWithConcurrency } from '../util/map-with-concurrency.js';

export interface SkillLoadOptions {
  readonly projectDir?: string;
  readonly userDir?: string;
  readonly pluginDirs?: ReadonlyArray<string | PluginSkillDir>;
  readonly builtinDir?: string;
  /** Folders the person added in the config (`skills.extraDirs`): theirs, just below `~/.moxxy/skills` and the shared ones. */
  readonly extraDirs?: ReadonlyArray<string>;
  /** Folders under the home other agents read too (`~/.claude/skills`, `~/.agents/skills`); `<name>/SKILL.md` only. */
  readonly sharedUserDirs?: ReadonlyArray<SharedSkillDir>;
  /** The same folders in the working folder (`.claude/skills`, `.agents/skills`). */
  readonly sharedProjectDirs?: ReadonlyArray<SharedSkillDir>;
  readonly logger?: Logger;
}

export interface SharedSkillDir {
  readonly dir: string;
  readonly folder: SharedSkillFolder;
}

/** A plugin's skills folder, and the package name of that plugin. */
export interface PluginSkillDir {
  readonly dir: string;
  readonly plugin: string;
}

interface SkillSource {
  readonly dir: string;
  readonly scope: SkillScope;
  readonly sharedFolder?: SharedSkillFolder;
  readonly plugin?: string;
}

export interface DiscoveredSkill extends Skill {
  readonly scope: SkillScope;
}

/** Skill files of one source read at the same time. Windows checks each file it has not seen before, one read at a time. */
const SKILL_READ_CONCURRENCY = 16;

export async function discoverSkills(opts: SkillLoadOptions = {}): Promise<ReadonlyArray<DiscoveredSkill>> {
  return startSkillDiscovery(opts)(opts.pluginDirs ?? []);
}

/**
 * Begin reading every skill whose folder is known, and take the plugins' folders
 * later: a chat reads its skills while its plugins still load. The result is the
 * one `discoverSkills` gives for the same folders.
 */
export function startSkillDiscovery(
  opts: Omit<SkillLoadOptions, 'pluginDirs'>,
): (pluginDirs: ReadonlyArray<string | PluginSkillDir>) => Promise<ReadonlyArray<DiscoveredSkill>> {
  const read = (sources: ReadonlyArray<SkillSource>): Promise<ReadonlyArray<DiscoveredSkill>[]> =>
    Promise.all(sources.map((source) => loadSource(source, opts.logger)));

  const before = read(opts.builtinDir ? [{ dir: opts.builtinDir, scope: 'builtin' }] : []);
  const after = read([
    ...(opts.extraDirs ?? []).map((dir) => ({ dir: dir.replace(/^~(?=$|[\\/])/, os.homedir()), scope: 'user' as const })),
    ...(opts.sharedUserDirs ?? []).map(({ dir, folder }) => ({ dir, scope: 'user' as const, sharedFolder: folder })),
    { dir: opts.userDir ?? defaultUserSkillsDir(), scope: 'user' },
    ...(opts.sharedProjectDirs ?? []).map(({ dir, folder }) => ({ dir, scope: 'project' as const, sharedFolder: folder })),
    ...(opts.projectDir ? [{ dir: opts.projectDir, scope: 'project' as const }] : []),
  ]);
  // A failure belongs to whoever asks for the skills; a start that ends sooner has nobody to tell.
  for (const reading of [before, after]) reading.catch(() => undefined);

  return async (pluginDirs) => {
    const plugins = read(pluginDirs.map((from) => ({ ...(typeof from === 'string' ? { dir: from } : from), scope: 'plugin' })));
    // Later sources win a name clash: Moxxy's own folder beats the shared one at the same level.
    const seenNames = new Map<string, DiscoveredSkill>();
    for (const skill of (await Promise.all([before, plugins, after])).flat(2)) seenNames.set(skill.frontmatter.name, skill);
    return [...seenNames.values()];
  };
}

async function loadSource(source: SkillSource, logger?: Logger): Promise<ReadonlyArray<DiscoveredSkill>> {
  const files = source.sharedFolder ? await listSharedDir(source.dir) : await listSource(source.dir, logger);
  const skills = await mapWithConcurrency(files, SKILL_READ_CONCURRENCY, (file) => loadFile(file, source, logger));
  return skills.filter((skill) => skill !== undefined);
}

/** Cap directory recursion so a pathologically deep (or hostile) skills tree can't blow the stack at boot. */
const MAX_SKILL_DIR_DEPTH = 8;

/** Every skill file of a source. Its folder can be a link itself; one to a whole disk is not searched. */
async function listSource(dir: string, logger?: Logger): Promise<string[]> {
  const linked = await fs.lstat(dir).then((stats) => stats.isSymbolicLink(), () => false);
  if (linked && isWholeDisk(await fs.realpath(dir).catch(() => dir))) return [];
  return listDir(dir, logger);
}

/** `/`, or the top of a drive on Windows. */
function isWholeDisk(dir: string): boolean {
  return dir === path.parse(dir).root;
}

/** Every skill file under `dir`. Links are followed, though not again inside a linked folder, so no circle of them is walked. */
async function listDir(dir: string, logger?: Logger, depth = 0, followLinks = true): Promise<string[]> {
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const entry of entries) {
    // macOS may copy AppleDouble metadata alongside the Markdown file.
    if (entry.name.startsWith('._')) continue;
    const linked = entry.isSymbolicLink();
    if (linked && !followLinks) continue;
    const target = linked ? await linkTarget(dir, entry.name) : entry;
    if (target?.isDirectory()) {
      if (depth >= MAX_SKILL_DIR_DEPTH) {
        logger?.warn('skill: directory too deep, not recursing', {
          path: path.join(dir, entry.name),
          maxDepth: MAX_SKILL_DIR_DEPTH,
        });
        continue;
      }
      out.push(...(await listDir(path.join(dir, entry.name), logger, depth + 1, followLinks && !linked)));
      continue;
    }
    if (target?.isFile() && entry.name.endsWith('.md')) out.push(path.join(dir, entry.name));
  }
  return out;
}

/** What a link in `dir` leads to; nothing for a broken one, a whole disk, or one that leads back to a folder `dir` is in. */
async function linkTarget(dir: string, name: string): Promise<import('node:fs').Stats | undefined> {
  try {
    const link = path.join(dir, name);
    const [target, here, stats] = await Promise.all([fs.realpath(link), fs.realpath(dir), fs.stat(link)]);
    return isWholeDisk(target) || here === target || here.startsWith(target + path.sep) ? undefined : stats;
  } catch {
    return undefined;
  }
}

/** The Agent Skills layout: each skill is `<dir>/<name>/SKILL.md`; other files are the skill's own references. */
async function listSharedDir(dir: string): Promise<string[]> {
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const file = path.join(dir, entry.name, 'SKILL.md');
    try {
      if ((await fs.stat(file)).isFile()) out.push(file);
    } catch {
      continue;
    }
  }
  return out;
}

async function loadFile(
  full: string,
  { scope, sharedFolder, plugin }: SkillSource,
  logger?: Logger,
): Promise<DiscoveredSkill | undefined> {
  let raw: string;
  try {
    raw = await fs.readFile(full, 'utf8');
  } catch (err) {
    // One unreadable .md (permission, race-deleted, symlink loop) must not
    // abort discovery of every remaining skill across every source — degrade
    // to skipping just this file, like the invalid-frontmatter case below.
    logger?.warn('skill: unreadable file, skipping', {
      path: full,
      error: err instanceof Error ? err.message : String(err),
    });
    return undefined;
  }
  const { frontmatter, body } = parseSkillFile(raw);
  const parsed = skillFrontmatterSchema.safeParse(frontmatter);
  if (!parsed.success) {
    logger?.warn('skill: invalid frontmatter, skipping', { path: full, issues: parsed.error.issues });
    return undefined;
  }
  // Auto-derive trigger fallbacks from the skill name when the
  // frontmatter `triggers:` field is missing/empty. Without this,
  // user-authored skills (or model-synthesized ones that skipped the
  // field) have no triggers at all — they're effectively invisible
  // to the trigger-match router and confusing in /skills listings.
  // We split the kebab-case name into words and also keep the full
  // slug as a literal trigger.
  const fm = parsed.data;
  const finalTriggers =
    fm.triggers && fm.triggers.length > 0 ? fm.triggers : deriveTriggers(fm.name);
  return {
    id: asSkillId(`${scope}/${fm.name}`),
    path: full,
    scope,
    frontmatter: { ...fm, triggers: finalTriggers },
    body: body.trimEnd(),
    ...(sharedFolder ? { sharedFolder } : {}),
    ...(plugin ? { plugin } : {}),
  };
}

/**
 * Derive trigger-like phrases from a kebab-case skill name. Best-effort
 * fallback for skills whose frontmatter omits the `triggers:` field —
 * gives the router and `/skills` listing *something* to show.
 */
function deriveTriggers(name: string): ReadonlyArray<string> {
  const parts = name.split('-').filter((p) => p.length > 1);
  const out = new Set<string>();
  out.add(name.replace(/-/g, ' '));
  for (const p of parts) out.add(p);
  return [...out];
}

export function defaultUserSkillsDir(): string {
  return moxxyPath('skills');
}

export function defaultProjectSkillsDir(cwd: string): string {
  return path.join(cwd, '.moxxy', 'skills');
}

/** `~/.claude/skills` and `~/.agents/skills`, read by Claude Code, Codex and OpenCode too. */
export function defaultSharedUserSkillsDirs(home: string = os.homedir()): SharedSkillDir[] {
  return sharedDirsIn(home);
}

/** `.claude/skills` and `.agents/skills` in the working folder. */
export function defaultSharedProjectSkillsDirs(cwd: string): SharedSkillDir[] {
  return sharedDirsIn(cwd);
}

function sharedDirsIn(base: string): SharedSkillDir[] {
  return [
    { dir: path.join(base, '.claude', 'skills'), folder: 'claude' },
    { dir: path.join(base, '.agents', 'skills'), folder: 'agents' },
  ];
}
