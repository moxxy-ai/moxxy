import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';
import type { AgentCliOrigin } from '@moxxy/sdk';

export type CliOrigin = AgentCliOrigin;

export interface CliProgram {
  readonly name: string;
  readonly command: string;
  readonly npmPackage?: string;
  /** Older packages of the same program. */
  readonly legacyNpmPackages?: ReadonlyArray<string>;
  /** The package does not start until its own install script ran. */
  readonly needsInstallScript?: boolean;
  /** Folders under the home, written with "/", where the vendor's installer puts the command. */
  readonly installDirs: ReadonlyArray<string>;
  readonly installerApp?: { readonly folder: string; readonly app: string; readonly program: string; readonly bundleId: string };
}

/** What a package tool must be given so that it writes to the folders of this copy. */
export interface ToolFolders { readonly args?: ReadonlyArray<string>; readonly env?: Readonly<Record<string, string>> }

export interface AgentCliSource {
  readonly origin: CliOrigin;
  readonly app?: string;
  readonly homebrew?: { readonly prefix: string; readonly name: string; readonly cask: boolean };
  readonly winget?: { readonly id: string };
  readonly npmPrefix?: string;
  /** Left out when the folders are not certain; no tool is started then. */
  readonly toolFolders?: ToolFolders;
  /** The npm package the command comes from, where the disk shows it. */
  readonly package?: string;
  /** The folder yarn keeps the packages in. */
  readonly globalFolder?: string;
  /** The version manager that has the copy, where it has no origin of its own. */
  readonly keptBy?: 'asdf' | 'proto';
  /** The folder a person works on the package in, linked in place of an installed one. */
  readonly workingFolder?: string;
  /** The project this copy belongs to. */
  readonly project?: string;
}

/** Reads the disk. What cannot be read is `undefined`, or an empty list. */
export interface CliFiles {
  readonly look: (path: string) => { readonly kind: 'file' | 'link' | 'other'; readonly size: number } | undefined;
  readonly linkTarget: (path: string) => string | undefined;
  readonly realPath: (path: string) => string | undefined;
  readonly list: (folder: string) => ReadonlyArray<string>;
  readonly read: (path: string) => Uint8Array | undefined;
}

export interface AgentCliOriginOptions { readonly home?: string; readonly platform?: NodeJS.Platform; readonly files?: CliFiles }

interface RunPlan {
  readonly kind: 'run';
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly env?: Readonly<Record<string, string>>;
  /** Where the tool is started when it must not be beside the copy: some remove that folder on the way, and then stand nowhere. */
  readonly startIn?: string;
  readonly optional?: string;
}

export type AgentCliUpdatePlan =
  | { readonly kind: 'own' }
  | RunPlan
  | { readonly kind: 'manual'; readonly hint: string };

// ---------------------------------------------------------------- the disk

/** Whatever the reason a path cannot be read, for the person it is as if nothing were there. */
export const nodeFiles: CliFiles = {
  look(path) {
    try {
      const seen = lstatSync(path);
      return { kind: seen.isSymbolicLink() ? 'link' : seen.isFile() ? 'file' : 'other', size: seen.size };
    } catch {
      return undefined;
    }
  },
  linkTarget(path) {
    try {
      return readlinkSync(path);
    } catch {
      return undefined;
    }
  },
  realPath(path) {
    try {
      return realpathSync(path);
    } catch {
      return undefined;
    }
  },
  list(folder) {
    try {
      return readdirSync(folder);
    } catch {
      return [];
    }
  },
  read(path) {
    try {
      return readFileSync(path);
    } catch {
      return undefined;
    }
  },
};

/** The disk of one platform. Paths have "/" between folders on every platform. */
interface Disk {
  readonly files: CliFiles;
  readonly windows: boolean;
}

function clean(disk: Disk, path: string): string {
  return disk.windows ? win32.normalize(path).replaceAll('\\', '/') : posix.normalize(path);
}

function real(disk: Disk, path: string): string | undefined {
  const found = disk.files.realPath(path);
  return found === undefined ? undefined : clean(disk, found);
}

function exists(disk: Disk, path: string): boolean {
  return disk.files.realPath(path) !== undefined;
}

/** "C:" alone would mean the current folder of that drive. */
function folderOf(path: string): string {
  if (/^[a-z]:\/$/i.test(path)) return path;
  return posix.dirname(path).replace(/^([a-z]:)$/i, '$1/');
}

/** Links in the folders above are followed even when the last part does not exist. */
function canonical(disk: Disk, path: string): string {
  const folder = folderOf(path);
  return real(disk, path) ?? (folder === path ? path : posix.join(canonical(disk, folder), posix.basename(path)));
}

function sameText(disk: Disk, a: string, b: string): boolean {
  return disk.windows ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function samePlace(disk: Disk, a: string, b: string): boolean {
  return sameText(disk, canonical(disk, a), canonical(disk, b));
}

function isInside(disk: Disk, path: string, folder: string): boolean {
  return sameText(disk, path.slice(0, folder.length + 1), `${folder}/`);
}

/** On Windows a person types a command without the ending of its file, whichever that is. Elsewhere a dot is part of the name. */
function isSameCommand(disk: Disk, file: string, command: string): boolean {
  if (!disk.windows) return posix.basename(file) === command;
  const { base, name } = win32.parse(file);
  return [base, name].some((typed) => sameText(disk, typed, command));
}

function holdsCommand(disk: Disk, folder: string, command: string): boolean {
  return disk.files.list(folder).some((name) => isSameCommand(disk, name, command) && exists(disk, `${folder}/${name}`));
}

function match(disk: Disk, path: string, pattern: RegExp): RegExpExecArray | undefined {
  return new RegExp(pattern.source, disk.windows ? 'i' : '').exec(path) ?? undefined;
}

/** Programs can be 200 MB; the text that names an owner is never longer than this. */
const LONGEST_TEXT = 64 * 1024;

function text(disk: Disk, path: string): string | undefined {
  const seen = disk.files.look(path);
  if (seen?.kind !== 'file' || seen.size > LONGEST_TEXT) return undefined;
  const bytes = disk.files.read(path);
  return bytes === undefined || bytes.includes(0) ? undefined : new TextDecoder().decode(bytes);
}

function json(disk: Disk, path: string): unknown {
  const content = text(disk, path);
  if (content === undefined) return undefined;
  try {
    return JSON.parse(content);
  } catch {
    return undefined;
  }
}

function pointedAt(disk: Disk, from: string, target: string): string {
  if (disk.windows ? win32.isAbsolute(target) : posix.isAbsolute(target)) return clean(disk, target);
  const asWritten = clean(disk, `${folderOf(from)}/${target}`);
  const folder = real(disk, folderOf(from));
  const followed = folder === undefined ? asWritten : clean(disk, `${folder}/${target}`);
  // `..` leads elsewhere when the folder of the link is itself a link.
  return real(disk, asWritten) === real(disk, followed) ? asWritten : followed;
}

// ---------------------------------------------------------------- the way from the command to its program

const MOST_STEPS = 40;

interface Step {
  readonly from: string;
  readonly to: string;
  readonly by: 'link' | 'script';
  /** The tools whose start scripts look like this one. */
  readonly writers: ReadonlyArray<Writer>;
}

interface Copy {
  readonly program: CliProgram;
  readonly disk: Disk;
  readonly home: string;
  readonly steps: ReadonlyArray<Step>;
  /** The path found, each path it leads to in turn, and where the last of them really is. */
  readonly places: ReadonlyArray<string>;
  /** The links lead to nothing, or in a circle. */
  readonly broken: boolean;
}

const START_SCRIPT = /^(?:#!.*\b(?:sh|bash|pwsh)\b|@)/;
const COMMENT = /^\s*(?:#|::|@?rem\b)/i;
/** The commands in one line; what stands between quotes stays whole. */
const COMMANDS = /(?:"[^"]*"|'[^']*'|[^"';&|])+/g;
/** The words in one command, still in their quotes. */
const WORDS = /(?:"[^"]*"|'[^']*'|[^\s"'])+/g;

function isStartScript(content: string | undefined): content is string {
  return content !== undefined && START_SCRIPT.test(content);
}

function commandsIn(content: string): ReadonlyArray<string> {
  const lines = content.split(/\r?\n/).filter((line) => !COMMENT.test(line));
  return lines.flatMap((line) => line.match(COMMANDS) ?? []);
}

function wordsIn(command: string): ReadonlyArray<string> {
  return command.replace(/^[\s@({]+/, '').match(WORDS) ?? [];
}

/** What can stand in front of the program in a command, a variable set for it included. */
const BEFORE_THE_PROGRAM = /^(?:then|else|do|exec|command|call|\w+=.*)$/i;

/** The program a command starts, and the words it is given, without their quotes. */
function wordsFromProgram(command: string): ReadonlyArray<string> {
  const words = wordsIn(command).map((word) => word.replace(/["']/g, ''));
  const program = words.findIndex((word) => !BEFORE_THE_PROGRAM.test(word));
  return program === -1 ? [] : words.slice(program);
}

const WRITERS = ['npm', 'pnpm', 'yarn', 'mise'] as const;
type Writer = (typeof WRITERS)[number];

/**
 * How the start scripts of each tool write a path that begins in the folder of the script. "…" stands for the rest of the
 * path; everything else is what the tool writes, with its quotes. Those with "%" are in ".cmd" files, "$basedir/" is in
 * ".ps1" files and in shell scripts, and the other two are in the shell scripts of the newest pnpm.
 */
const PATH_FROM_SCRIPT: Readonly<Record<Writer, ReadonlyArray<string>>> = {
  npm: [String.raw`"%dp0%\…"`, '"$basedir/…"'],
  pnpm: [String.raw`"%~dp0\…"`, '"$basedir/…"', `"$basedir_abs"/'…'`, `"$basedir_win"/'…'`],
  yarn: [String.raw`"%~dp0\…"`, '"$basedir/…"'],
  mise: [String.raw`"%~dp0\…"`, '"$basedir/…"'],
};
/** A word about the folder of the script, in whatever spelling. */
const NAMES_ITS_FOLDER = /basedir|dp0/i;

function pathFromScript(word: string, writer: Writer): string | undefined {
  for (const spelling of PATH_FROM_SCRIPT[writer]) {
    const [before = '', mark = ''] = spelling.split('…');
    const end = word.indexOf(mark, before.length);
    if (word.startsWith(before) && end === word.length - mark.length) return word.slice(before.length, end);
  }
  return undefined;
}

/** Begins with "exec" or with a program in quotes, or hands all arguments on in a ".cmd". Anything else only mentions a path. */
function startsProgram(words: ReadonlyArray<string>): boolean {
  const first = words.find((word) => !/^(?:then|else|do)$/i.test(word)) ?? '';
  return first === 'exec' || first.startsWith('"') || (words.includes('%*') && !/^(?:echo|if|set)$/i.test(first));
}

/** The one file these words lead to, if this tool could have written them all. */
function targetIn(disk: Disk, words: ReadonlyArray<string>, writer: Writer): string | undefined {
  const targets = new Set<string>();
  for (const word of words) {
    const path = pathFromScript(word, writer);
    if (path === undefined) return undefined;
    // A name without a folder is the Node or cmd that may lie beside the script.
    if (clean(disk, path).includes('/')) targets.add(clean(disk, path));
  }
  const [target, ...others] = targets;
  return others.length === 0 ? target : undefined;
}

/** Only the commands that run the program count: others name folders of unrelated tools. */
function stepByScript(disk: Disk, from: string): Step | undefined {
  const content = text(disk, from);
  if (!isStartScript(content)) return undefined;
  const words = commandsIn(content).map(wordsIn).filter(startsProgram).flat().filter((word) => NAMES_ITS_FOLDER.test(word));
  const writers = WRITERS.filter((writer) => targetIn(disk, words, writer) !== undefined);
  const target = writers[0] && targetIn(disk, words, writers[0]);
  return target === undefined ? undefined : { from, to: pointedAt(disk, from, target), by: 'script', writers };
}

function nextStep(disk: Disk, from: string): Step | undefined {
  if (disk.files.look(from)?.kind !== 'link') return stepByScript(disk, from);
  const target = disk.files.linkTarget(from);
  return target === undefined ? undefined : { from, to: pointedAt(disk, from, target), by: 'link', writers: [] };
}

function stepsFrom(disk: Disk, file: string): ReadonlyArray<Step> {
  const steps: Step[] = [];
  for (let next = nextStep(disk, file); next !== undefined && steps.length < MOST_STEPS; next = nextStep(disk, next.to)) steps.push(next);
  return steps;
}

function copyAt(program: CliProgram, file: string, disk: Disk, home: string): Copy {
  const steps = stepsFrom(disk, file);
  const last = steps.at(-1)?.to ?? file;
  const places = [file, ...steps.map((step) => step.to), real(disk, last) ?? last];
  const broken = steps.length === MOST_STEPS || (steps.at(-1)?.by === 'link' && disk.files.look(last) === undefined);
  return { program, disk, home, steps, places, broken };
}

function firstMatch(copy: Copy, pattern: RegExp): RegExpExecArray | undefined {
  for (const place of copy.places) {
    const found = match(copy.disk, place, pattern);
    if (found !== undefined) return found;
  }
  return undefined;
}

// ---------------------------------------------------------------- apps and the vendor's installer

const IN_AN_APP = /^(.+?\/([^/]+)\.app)\/Contents\//;

function app(copy: Copy): AgentCliSource | undefined {
  const name = firstMatch(copy, IN_AN_APP)?.[2];
  if (name === undefined) return undefined;
  return isInstallerApp(copy) ? { origin: 'installer' } : { origin: 'app', app: name };
}

/** Some vendors ship the command itself as an app. Nobody opens that app, so the command has to update it. */
function isInstallerApp({ disk, home, places, program: { installerApp } }: Copy): boolean {
  const file = places.at(-1);
  if (installerApp === undefined || file === undefined) return false;
  const bundle = match(disk, file, IN_AN_APP)?.[1];
  if (bundle === undefined || !bundle.startsWith(`${canonical(disk, `${home}/${installerApp.folder}`)}/`)) return false;
  const isNamed = posix.basename(bundle, '.app') === posix.basename(installerApp.app, '.app') && file === `${bundle}/${installerApp.program}`;
  return isNamed && bundleIdentifier(`${bundle}/Contents/Info.plist`) === installerApp.bundleId;
}

function bundleIdentifier(plist: string): string | undefined {
  const args = ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', plist];
  try {
    return execFileSync('/usr/bin/plutil', args, { timeout: 1000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return undefined;
  }
}

function installer({ disk, home, places, program }: Copy): AgentCliSource | undefined {
  const commands = places.filter((place) => isSameCommand(disk, place, program.command)).map((place) => folderOf(place));
  const folders = program.installDirs.map((folder) => `${home}/${folder}`);
  return folders.some((folder) => commands.some((command) => samePlace(disk, folder, command))) ? { origin: 'installer' } : undefined;
}

// ---------------------------------------------------------------- tools that start the program themselves

/** The link that leads from the command to the launcher of a tool instead of to the program. */
function launchedBy({ disk, steps }: Copy, launcher: string): string | undefined {
  return steps.find(({ from, to }) => isSameCommand(disk, to, launcher) && !isSameCommand(disk, from, launcher))?.from;
}

/** The small program some tools write on Windows. It is theirs when a file of their own lies beside it. */
function programBeside(copy: Copy, ending: '.bunx' | '.shim'): string | undefined {
  return copy.places.find((place) => {
    const { name, ext } = win32.parse(place);
    return ext.toLowerCase() === '.exe' && exists(copy.disk, `${folderOf(place)}/${name}${ending}`);
  });
}

/**
 * The word that has a version manager run something; options of the manager can stand before it.
 * The files asdf writes say `exec asdf exec "ni" "$@"`, those of Volta on Windows `volta run %~n0 %*`. mise mostly writes
 * links or programs, but documents `mise exec -- ni`, `mise x` for short, and `mise run` for a task.
 */
const RUN_REQUESTS = { asdf: ['exec'], volta: ['run'], mise: ['exec', 'x', 'run'] } satisfies Record<string, ReadonlyArray<string>>;

function scriptStarting({ disk, places }: Copy, isMeant: (program: string, given: ReadonlyArray<string>) => boolean): string | undefined {
  return places.find((place) => {
    const content = text(disk, place);
    return isStartScript(content) && commandsIn(content).map(wordsFromProgram).some(([program, ...given]) => program !== undefined && isMeant(program, given));
  });
}

/** The start script that has a version manager run the program. */
function scriptAsking(copy: Copy, manager: keyof typeof RUN_REQUESTS): string | undefined {
  const requests: ReadonlyArray<string> = RUN_REQUESTS[manager];
  return scriptStarting(copy, (program, given) => {
    const request = given.find((word) => !word.startsWith('-'));
    return isSameCommand(copy.disk, program, manager) && request !== undefined && requests.includes(request);
  });
}

function ourPackages({ npmPackage, legacyNpmPackages = [] }: CliProgram): ReadonlyArray<string> {
  return npmPackage === undefined ? legacyNpmPackages : [npmPackage, ...legacyNpmPackages];
}

function ourPackageIn({ disk, program }: Copy, packages: string): string | undefined {
  return ourPackages(program).find((name) => exists(disk, `${packages}/${name}`));
}

/** The one of our packages that has `part` as its program for some system. */
function ourPackageWith({ disk, program }: Copy, packages: string, part: string): string | undefined {
  return ourPackages(program).find((name) => {
    const manifest = json(disk, `${packages}/${name}/package.json`) as { optionalDependencies?: unknown } | null | undefined;
    const parts = manifest?.optionalDependencies;
    return typeof parts === 'object' && parts !== null && Object.hasOwn(parts, part);
  });
}

/** A tool that lists other packages and none of ours got this command from something else. */
function mayHoldOurs(copy: Copy, packages: string): boolean {
  return copy.disk.files.list(packages).length === 0 || ourPackageIn(copy, packages) !== undefined;
}

function volta(copy: Copy): AgentCliSource | undefined {
  const command = launchedBy(copy, 'volta-shim') ?? scriptAsking(copy, 'volta');
  if (command === undefined) return undefined;
  const [, home] = match(copy.disk, command, /^(.+)\/bin\/[^/]+$/) ?? [];
  const certain = home !== undefined && exists(copy.disk, `${home}/tools`) && mayHoldOurs(copy, `${home}/tools/image/packages`);
  return certain ? { origin: 'volta', toolFolders: { env: { VOLTA_HOME: home } } } : { origin: 'volta' };
}

function vitePlus(copy: Copy): AgentCliSource | undefined {
  const root = copy.disk.windows ? vitePlusOnWindows(copy) : vitePlusBehindLink(copy);
  if (root === undefined) return undefined;
  const packages = copy.disk.windows ? `${root}/data/packages` : `${root}/packages`;
  return isOnlyVitePlus(copy, root) && mayHoldOurs(copy, packages) ? { origin: 'vite-plus', toolFolders: {} } : { origin: 'vite-plus' };
}

function vitePlusBehindLink(copy: Copy): string | undefined {
  const command = launchedBy(copy, 'vp');
  return command === undefined ? undefined : folderOf(folderOf(command));
}

/** The command is a program with a ".shim" beside it. Other tools have such pairs too, so the folder has to be one of Vite+. */
function vitePlusOnWindows(copy: Copy): string | undefined {
  const command = programBeside(copy, '.shim');
  if (command === undefined) return undefined;
  const root = folderOf(folderOf(command));
  const isUsual = usualVitePlus(copy).some((folder) => samePlace(copy.disk, folder, root));
  return holdsCommand(copy.disk, `${root}/bin`, 'vp') && (isUsual || exists(copy.disk, `${root}/data/packages`)) ? root : undefined;
}

function usualVitePlus({ disk, home }: Copy): ReadonlyArray<string> {
  return [disk.windows ? `${home}/AppData/Local/vite-plus` : `${home}/.local/share/vite-plus`, `${home}/.vite-plus`];
}

/** "vp" picks its folder itself, so it reaches this copy only from a usual folder, with no second Vite+ in the other one. */
function isOnlyVitePlus(copy: Copy, root: string): boolean {
  const inUse = usualVitePlus(copy).filter((folder) => holdsCommand(copy.disk, `${folder}/bin`, 'vp'));
  return inUse.length === 1 && inUse.every((folder) => samePlace(copy.disk, folder, root));
}

/** Where the command ends up: as the last link says it, and with every folder link followed. */
function ends(copy: Copy): ReadonlyArray<string> {
  return copy.places.slice(-2);
}

function toolIn(copy: Copy, installs: RegExp): string | undefined {
  return ends(copy).map((end) => match(copy.disk, end, installs)?.[1]).find((tool) => tool !== undefined);
}

function foldersAbove(path: string): ReadonlyArray<string> {
  const folder = folderOf(path);
  return folder === path ? [] : [folder, ...foldersAbove(folder)];
}

/** The part of a path right below a folder that has the given mark in it. */
function toolBelowMark(copy: Copy, isMarked: (folder: string) => boolean): string | undefined {
  for (const end of ends(copy)) {
    const marked = foldersAbove(end).find(isMarked);
    if (marked !== undefined) return end.slice(marked.length + 1).split('/')[0];
  }
  return undefined;
}

/** A global npm install in a Node that a version manager keeps belongs to npm, not to the manager. */
function isNpmOfNode(copy: Copy, tool = ''): boolean {
  const prefix = npm(copy)?.npmPrefix;
  if (prefix === undefined) return false;
  return /^node(?:js)?$/i.test(tool) || holdsCommand(copy.disk, copy.disk.windows ? prefix : `${prefix}/bin`, 'node');
}

function keeps(copy: Copy, tool: string | undefined): boolean {
  return tool !== undefined && !isNpmOfNode(copy, tool);
}

/** Asks mise, or starts a program from its folder. A script that leads to a program elsewhere only uses a tool mise has. */
function isMiseScript(copy: Copy): boolean {
  const startsToolOfMise = (program: string): boolean => match(copy.disk, clean(copy.disk, program), /\/mise\/(?:installs|i)\//) !== undefined;
  const script = scriptAsking(copy, 'mise') ?? scriptStarting(copy, startsToolOfMise);
  return script !== undefined && copy.steps.every(({ by }) => by === 'link');
}

function mise(copy: Copy): AgentCliSource | undefined {
  const isShim = launchedBy(copy, 'mise') !== undefined || firstMatch(copy, /\/mise\/(?:shims|command-wrappers\/bin)\/[^/]+$/) !== undefined || isMiseScript(copy);
  const tool = toolIn(copy, /\/mise\/(?:installs|i)\/([^/]+)\//) ?? toolBelowMark(copy, (folder) => exists(copy.disk, `${folder}/.mise-installs.toml`));
  return isShim || keeps(copy, tool) ? { origin: 'mise' } : undefined;
}

function asdf(copy: Copy): AgentCliSource | undefined {
  const isShim = scriptAsking(copy, 'asdf') !== undefined;
  const isInstalls = (folder: string): boolean => /\/installs$/.test(folder) && ['plugins', 'shims'].every((name) => exists(copy.disk, `${folder}/../${name}`));
  const tool = toolIn(copy, /\/\.asdf\/installs\/([^/]+)\//) ?? toolBelowMark(copy, isInstalls);
  return isShim || keeps(copy, tool) ? { origin: 'unknown', keptBy: 'asdf' } : undefined;
}

function proto(copy: Copy): AgentCliSource | undefined {
  const isShim = firstMatch(copy, /\/\.proto\/shims\/[^/]+$/) !== undefined;
  return isShim || keeps(copy, toolIn(copy, /\/\.proto\/tools\/([^/]+)\//)) ? { origin: 'unknown', keptBy: 'proto' } : undefined;
}

function homebrew(copy: Copy): AgentCliSource | undefined {
  for (const end of ends(copy)) {
    const [, prefix, kind, name, version] = match(copy.disk, end, /^(.+)\/(Cellar|Caskroom)\/([^/]+)\/([^/]+)\//) ?? [];
    if (prefix === undefined || kind === undefined || name === undefined || version === undefined) continue;
    if (isNpmOfFormula(copy, name, `${prefix}/${kind}/${name}/${version}`)) return undefined;
    // Its programs can outlive a Homebrew that was removed.
    if (!exists(copy.disk, `${prefix}/bin/brew`)) return { origin: 'homebrew' };
    return { origin: 'homebrew', homebrew: { prefix, name, cask: kind === 'Caskroom' } };
  }
  return undefined;
}

/** Only the Node of Homebrew has global packages of the person; other formulas built with npm keep theirs inside. */
function isNpmOfFormula(copy: Copy, formula: string, folder: string): boolean {
  const prefix = npm(copy)?.npmPrefix;
  return prefix !== undefined && /^node(?:@|$)/.test(formula) && samePlace(copy.disk, prefix, folder);
}

/** The folder is named after the id and the source of the package; both may have "_" in them. */
const WINGET_PACKAGE = /^(.+?)_(?:[^_]+_[a-z0-9]{13}|[^_]+)$/i;

function winget(copy: Copy): AgentCliSource | undefined {
  const folder = firstMatch(copy, /\/WinGet\/Packages\/([^/]+)\//)?.[1] ?? packageOfWingetCommand(copy);
  const id = WINGET_PACKAGE.exec(folder ?? '')?.[1];
  return id === undefined || isNpmOfNode(copy) ? undefined : { origin: 'winget', winget: { id } };
}

/** For a command in "Links" that is not a readable link: the one package that has a program of this name. */
function packageOfWingetCommand(copy: Copy): string | undefined {
  const [, root, command] = firstMatch(copy, /^(.+\/WinGet)\/Links\/([^/]+)$/) ?? [];
  if (root === undefined) return undefined;
  const [found, ...others] = copy.disk.files.list(`${root}/Packages`).filter((name) => exists(copy.disk, `${root}/Packages/${name}/${command}`));
  return others.length === 0 ? found : undefined;
}

// ---------------------------------------------------------------- package tools

const PACKAGE = String.raw`((?:@[^/]+/)?[^@./][^/]*)`;

/** Links and start scripts that lead from a folder of commands into a folder of packages. */
function stepsIntoPackages(copy: Copy): ReadonlyArray<Step> {
  return copy.steps.filter(({ from, to }) => to.includes('/node_modules/') && !from.includes('/node_modules/'));
}

const PNPM_HOME_PACKAGES = new RegExp(`^(.+?)/global/v?\\d+/(?:.+/)?node_modules/${PACKAGE}/`);
const PNPM_OTHER_PACKAGES = new RegExp(`^.+/(?:\\d+/\\.pnpm|v\\d+)/[^/]+/node_modules/${PACKAGE}/`);

function pnpm(copy: Copy): AgentCliSource | undefined {
  for (const { from, to, by } of stepsIntoPackages(copy)) {
    const [, home, name] = match(copy.disk, to, PNPM_HOME_PACKAGES) ?? [];
    if (home !== undefined && name !== undefined) return { origin: 'pnpm', package: name, ...pnpmFolders(copy.disk, home, folderOf(from)) };
    const other = by === 'script' ? match(copy.disk, to, PNPM_OTHER_PACKAGES)?.[1] : undefined;
    if (other !== undefined) return { origin: 'pnpm', package: other };
  }
  return undefined;
}

/**
 * pnpm puts commands into PNPM_HOME, and since version 11 into its "bin". Any other folder was set apart from it.
 * The pnpm that updates may be older or newer than the one that brought the copy, so it is told which of the two to use.
 */
function pnpmFolders(disk: Disk, home: string, commands: string): Pick<AgentCliSource, 'toolFolders'> {
  const usual = [home, `${home}/bin`].some((folder) => samePlace(disk, folder, commands));
  return usual ? { toolFolders: { env: { PNPM_HOME: home }, args: [`--config.global-bin-dir=${commands}`] } } : {};
}

/** The folder that holds the "node_modules" the command leads to. */
function packagesFolder(copy: Copy): string | undefined {
  return firstMatch(copy, /^(.+?)\/node_modules\//)?.[1];
}

function packageName(copy: Copy): string | undefined {
  return firstMatch(copy, new RegExp(`^.+?/node_modules/${PACKAGE}/`))?.[1];
}

const PROJECT_FIELDS = ['name', 'version', 'scripts', 'workspaces', 'devDependencies'];

function describesProject(disk: Disk, folder: string): boolean {
  const manifest = json(disk, `${folder}/package.json`);
  return typeof manifest === 'object' && manifest !== null && PROJECT_FIELDS.some((field) => field in manifest);
}

const FILES_OF_TOOLS = ['node_modules', 'package.json', 'yarn.lock', '.yarnrc', 'yarn-error.log', 'bun.lock', 'bun.lockb', 'bunfig.toml', '.npmrc', '.DS_Store', 'desktop.ini'];

function holdsOnlyPackages(disk: Disk, folder: string): boolean {
  return !describesProject(disk, folder) && disk.files.list(folder).every((name) => FILES_OF_TOOLS.includes(name));
}

/** A global folder and a project look alike. The usual name, or a lock file with nothing of a person beside it, tells them apart. */
function isGlobalFolder(disk: Disk, folder: string, usualName: RegExp, locks: ReadonlyArray<string>): boolean {
  if (match(disk, folder, usualName) !== undefined) return !describesProject(disk, folder);
  return holdsOnlyPackages(disk, folder) && locks.some((lock) => exists(disk, `${folder}/${lock}`));
}

function leadsInto(disk: Disk, steps: ReadonlyArray<Step>, folder: string): Step | undefined {
  return steps.find(({ from, to }) => isInside(disk, to, folder) && !isInside(disk, from, folder));
}

function bunFolders(packages: string, commands: string): ToolFolders {
  return { env: { BUN_INSTALL_GLOBAL_DIR: packages, BUN_INSTALL_BIN: commands } };
}

/** The command is a small program; the ".bunx" beside it is what bun alone leaves there. */
function bunOnWindows(copy: Copy): AgentCliSource | undefined {
  const command = programBeside(copy, '.bunx');
  if (command === undefined || command.includes('/node_modules/')) return undefined;
  const commands = folderOf(command);
  const packages = `${folderOf(commands)}/install/global`;
  const name = ourPackageIn(copy, `${packages}/node_modules`);
  return name === undefined ? { origin: 'bun' } : { origin: 'bun', package: name, toolFolders: bunFolders(packages, commands) };
}

/** bun links a command straight to its package, or to the part of it for this system; a link by way of ".bin" belongs to a project. */
function bun(copy: Copy): AgentCliSource | undefined {
  if (copy.disk.windows) return bunOnWindows(copy);
  const packages = packagesFolder(copy);
  if (packages === undefined || !isGlobalFolder(copy.disk, packages, /\/install\/global$/, ['bun.lock', 'bun.lockb'])) return undefined;
  const step = leadsInto(copy.disk, copy.steps, `${packages}/node_modules`);
  if (step === undefined || isInside(copy.disk, step.to, `${packages}/node_modules/.bin`)) return undefined;
  const linked = packageName(copy);
  const name = (linked && ourPackageWith(copy, `${packages}/node_modules`, linked)) ?? linked;
  return { origin: 'bun', package: name, toolFolders: bunFolders(packages, folderOf(step.from)) };
}

function yarn(copy: Copy): AgentCliSource | undefined {
  const packages = packagesFolder(copy);
  if (packages === undefined || !isYarnFolder(copy, packages)) return undefined;
  const prefix = yarnPrefix(copy, packages);
  const source: AgentCliSource = { origin: 'yarn', package: packageName(copy), globalFolder: packages };
  return prefix === undefined ? source : { ...source, toolFolders: { args: ['--global-folder', packages, '--prefix', prefix] } };
}

/** On Windows only yarn writes a start script that runs another one among the packages. */
function isYarnFolder({ disk, steps }: Copy, packages: string): boolean {
  const byScript = disk.windows && leadsInto(disk, steps, `${packages}/node_modules/.bin`)?.by === 'script';
  return isGlobalFolder(disk, packages, /\/yarn\/(?:data\/)?global$/, ['yarn.lock']) || (byScript && holdsOnlyPackages(disk, packages));
}

/** yarn writes commands to "bin" of its prefix. A command found among the packages has its twin in a usual prefix. */
function yarnPrefix({ disk, home, steps, places }: Copy, packages: string): string | undefined {
  const usual = disk.windows ? [`${home}/AppData/Local/Yarn`, `${home}/AppData/Roaming/npm`] : [`${home}/.yarn`, `${home}/.local`, '/usr/local'];
  const twins = usual.map((prefix) => `${prefix}/bin/${posix.basename(places[0] ?? '')}`);
  for (const way of [steps, ...twins.map((twin) => stepsFrom(disk, twin))]) {
    const command = leadsInto(disk, way, `${packages}/node_modules/.bin`)?.from;
    const [, prefix] = match(disk, command ?? '', /^(.+)\/bin\/[^/]+$/) ?? [];
    if (prefix !== undefined) return prefix;
  }
  return undefined;
}

/** An installed package lies in some "node_modules"; one linked by "npm link" and the like does not. */
function workingFolder(copy: Copy): string | undefined {
  const folder = real(copy.disk, `${packagesFolder(copy)}/node_modules/${packageName(copy)}`);
  return folder?.includes('/node_modules/') ? undefined : folder;
}

function project(copy: Copy): AgentCliSource | undefined {
  const folder = packagesFolder(copy);
  return folder === undefined ? undefined : { origin: 'unknown', package: packageName(copy), project: folder };
}

/** A folder such as `default` can be switched to another Node later; the update goes to the folder it stands for now. */
function folderBehind(disk: Disk, folder: string): string {
  return stepsFrom(disk, folder).at(-1)?.to ?? folder;
}

/**
 * A folder with a `package.json` is a project. Only in a folder that is surely npm's own does it have to say more than
 * which packages it needs: npm leaves such a file there when someone installs a package without "--global".
 */
function isProject(disk: Disk, folder: string, surelyNpm: boolean): boolean {
  return surelyNpm ? describesProject(disk, folder) : exists(disk, `${folder}/package.json`);
}

/** On Windows npm keeps "node_modules" beside the commands. */
function npmOnWindows(copy: Copy): AgentCliSource | undefined {
  const prefix = packagesFolder(copy);
  if (prefix === undefined || isProject(copy.disk, prefix, match(copy.disk, prefix, /\/AppData\/Roaming\/npm$/) !== undefined)) return undefined;
  const command = leadsInto(copy.disk, copy.steps, `${prefix}/node_modules`)?.from;
  if (command === undefined || !samePlace(copy.disk, folderOf(command), prefix)) return undefined;
  return { origin: 'npm', npmPrefix: folderBehind(copy.disk, prefix), package: packageName(copy) };
}

function npm(copy: Copy): AgentCliSource | undefined {
  if (copy.disk.windows) return npmOnWindows(copy);
  const [, prefix, name] = firstMatch(copy, new RegExp(`^(.+?)/lib/node_modules/${PACKAGE}/`)) ?? [];
  if (prefix === undefined || name === undefined) return undefined;
  const surelyNpm = copy.steps.some(({ from }) => samePlace(copy.disk, folderOf(from), `${prefix}/bin`));
  if (isProject(copy.disk, `${prefix}/lib`, surelyNpm)) return undefined;
  return { origin: 'npm', npmPrefix: folderBehind(copy.disk, prefix), package: name };
}

// ---------------------------------------------------------------- the owner of a copy

type Owner = (copy: Copy) => AgentCliSource | undefined;

/** A start script that leads to the packages of one tool in the spelling of another is the work of neither. */
function byItsScript(tool: Writer, owner: Owner): Owner {
  return (copy) => {
    const source = owner(copy);
    const isOwn = stepsIntoPackages(copy).every(({ by, writers }) => by === 'link' || writers.includes(tool));
    return source === undefined || isOwn ? source : { origin: 'unknown' };
  };
}

/**
 * The first owner that finds its own traces has the copy. What the command points at comes first, then what lies in the
 * folder it points into; a folder counts by its name alone only at the very end.
 */
const OWNERS: ReadonlyArray<Owner> = [
  // The program is part of an app.
  app,
  // The command starts a tool, and the tool picks the program.
  volta,
  vitePlus,
  mise,
  asdf,
  proto,
  // The program lies in the folder of a tool that brings whole programs, whatever it was built with.
  homebrew,
  winget,
  // The command leads into a folder of packages. bun writes no start scripts.
  byItsScript('pnpm', pnpm),
  bun,
  byItsScript('yarn', yarn),
  byItsScript('npm', npm),
  project,
  // The command only sits in a folder the vendor uses.
  installer,
];

/** Paths for a person and for a tool of Windows, written as the path that was found. */
function writtenAs(file: string, source: AgentCliSource): AgentCliSource {
  if (!file.includes('\\')) return source;
  const path = (value: string): string => value.replace(/^([a-z]:)$/i, '$1/').replaceAll('/', '\\');
  const maybe = (value: string | undefined): string | undefined => (value === undefined ? undefined : path(value));
  const env = Object.fromEntries(Object.entries(source.toolFolders?.env ?? {}).map(([name, value]) => [name, path(value)]));
  return {
    ...source,
    npmPrefix: maybe(source.npmPrefix),
    globalFolder: maybe(source.globalFolder),
    project: maybe(source.project),
    workingFolder: maybe(source.workingFolder),
    toolFolders: source.toolFolders && { args: source.toolFolders.args?.map(path), env },
  };
}

function ownerOf(copy: Copy): AgentCliSource {
  if (copy.broken) return { origin: 'unknown' };
  for (const owner of OWNERS) {
    const source = owner(copy);
    if (source !== undefined) return isInstalledPackage(source) ? { ...source, workingFolder: workingFolder(copy) } : source;
  }
  return { origin: 'unknown' };
}

function isInstalledPackage(source: AgentCliSource): boolean {
  return source.package !== undefined && source.project === undefined;
}

export function agentCliOrigin(program: CliProgram, file: string, opts: AgentCliOriginOptions = {}): AgentCliSource {
  const disk: Disk = { files: opts.files ?? nodeFiles, windows: (opts.platform ?? process.platform) === 'win32' };
  const copy = copyAt(program, clean(disk, file), disk, clean(disk, opts.home ?? homedir()));
  return copy.disk.windows ? writtenAs(file, ownerOf(copy)) : ownerOf(copy);
}

// ---------------------------------------------------------------- text for a shell

interface Quotes {
  readonly mark: '"' | "'";
  /** What is typed for a character that would end the quotes or change between them. All others stand as they are. */
  readonly instead: Readonly<Record<string, string>>;
}

/** For sh, bash, zsh and fish. Only fish gives the backslash a meaning between the quotes; outside them all agree on it. */
const UNIX: Quotes = { mark: "'", instead: { "'": String.raw`'\''`, '\\': String.raw`'\\'` } };
/** PowerShell reads typographic quotes as plain ones. */
const POWERSHELL: Quotes = { mark: "'", instead: { "'": "''", '‘': '‘‘', '’': '’’', '‚': '‚‚', '‛': '‛‛' } };
/** The only quotes cmd knows. PowerShell fills in what these hold, so they are for texts without FILLED_IN. */
const POWERSHELL_AND_CMD: Quotes = { mark: '"', instead: {} };
const FILLED_IN = /[$`"“”„]/;

/** The one way a text is put in quotes, so that the shell hands on that very text. */
function quoted(text: string, { mark, instead }: Quotes): string {
  let typed = '';
  for (const character of text) typed += instead[character] ?? character;
  return mark + typed + mark;
}

/**
 * Letters and digits of ASCII, "/", ".", "_" and "-". Every other character means something to some shell, or, like the
 * typographic quotes, is not worth the doubt.
 */
const PLAIN_IN_EVERY_SHELL = /^[a-z\d/._-]+$/i;
const WINDOWS_PATH = /^(?:[a-z]:|[\\/]{2})/i;

/** A hint does not say which shell it is for, and on Windows a person may well open cmd. So its quotes suit both where they can. */
function pathInHint(path: string): string {
  if (PLAIN_IN_EVERY_SHELL.test(path)) return path;
  if (!WINDOWS_PATH.test(path)) return quoted(path, UNIX);
  return quoted(path, FILLED_IN.test(path) ? POWERSHELL : POWERSHELL_AND_CMD);
}

/** Options and packages may have "@" and one "=" in them. In front, or behind another one, zsh can take "=" for a program to look up. */
const PLAIN_ARGUMENT_ON_UNIX = /^[a-z\d@-][\w/.@-]*(?:=[\w/.@-]*)?$/i;
/** PowerShell takes "@" in front for a list of its own, a digit for a number, and cuts "-a.b" in two. */
const PLAIN_ARGUMENT_IN_POWERSHELL = /^(?:(?:--)?[a-z][\w/.@=-]*|-[a-z]+)$/i;

/**
 * The plan as one line for the usual shell of the platform. Unlike a hint it is for one known shell: on Windows it sets
 * variables in the way of PowerShell, which cmd cannot read anyway, so it needs no quotes that suit cmd.
 */
export function commandToType(plan: RunPlan, platform: NodeJS.Platform): string {
  return platform === 'win32' ? typedInPowerShell(plan) : typedOnUnix(plan);
}

/** How one shell wants the parts of a line typed. */
interface Typing {
  /** With everything that has to stand between it and the next part. */
  readonly variable: (name: string, value: string) => string;
  readonly program: (command: string) => string;
  readonly argument: (text: string) => string;
}

function typedLine({ command, args, env = {} }: RunPlan, { variable, program, argument }: Typing): string {
  let line = '';
  for (const [name, value] of Object.entries(env)) line += variable(name, value);
  line += program(command);
  for (const text of args) line += ` ${argument(text)}`;
  return line;
}

function typedOnUnix(plan: RunPlan): string {
  const path = (text: string): string => (PLAIN_IN_EVERY_SHELL.test(text) ? text : quoted(text, UNIX));
  return typedLine(plan, {
    variable: (name, value) => `${name}=${path(value)} `,
    program: path,
    argument: (text) => (PLAIN_ARGUMENT_ON_UNIX.test(text) ? text : path(text)),
  });
}

/**
 * The variables stay set in the window: PowerShell has no way to set them for one command. Before version 7.3 it also loses
 * a double quote or an empty argument on the way to a program, and before 7.5 an empty variable. No plan here has any.
 */
function typedInPowerShell(plan: RunPlan): string {
  const isPlain = (text: string): boolean => PLAIN_ARGUMENT_IN_POWERSHELL.test(text);
  return typedLine(plan, {
    variable: (name, value) => `$env:${name}=${quoted(value, POWERSHELL)}; `,
    // A text in quotes at the start is only shown; "&" starts it.
    program: (command) => (isPlain(command) ? command : `& ${quoted(command, POWERSHELL)}`),
    argument: (text) => (isPlain(text) ? text : quoted(text, POWERSHELL)),
  });
}

// ---------------------------------------------------------------- the plan

const OWN: AgentCliUpdatePlan = { kind: 'own' };

function manual(hint: string): AgentCliUpdatePlan {
  return { kind: 'manual', hint };
}

function byHand(program: CliProgram): AgentCliUpdatePlan {
  return manual(`it was installed by hand or with a tool Moxxy does not know, which is why Moxxy cannot update it; update it the same way you installed it, or remove it and install ${program.name} from Moxxy`);
}

function npmCommand(name: string, prefix: string): string {
  return `npm install ${name}@latest --global --prefix ${pathInHint(prefix)}`;
}

/** The command belongs to a package this program does not come from; ours would only collide with it. */
function fromAnotherPackage(ours: string, theirs: string, { origin, npmPrefix }: AgentCliSource): AgentCliUpdatePlan {
  const how = npmPrefix === undefined ? `update ${theirs} with ${origin}` : `update it with: ${npmCommand(theirs, npmPrefix)}`;
  return manual(`it comes from the npm package ${theirs}, not from ${ours}; ${how}`);
}

/** What the person does with a tool of packages. npm and yarn take their folders in the command, so it can be typed as it is. */
function updateWith(tool: string, { origin, package: name, npmPrefix, toolFolders }: AgentCliSource): string {
  if (name === undefined) return `update it with ${tool}`;
  if (npmPrefix !== undefined) return `update it with: ${npmCommand(name, npmPrefix)}`;
  if (origin === 'yarn' && toolFolders?.args !== undefined) return `update it with: yarn global add ${name}@latest ${toolFolders.args.map(pathInHint).join(' ')}`;
  return `update the package ${name} with ${tool}`;
}

const PACKAGE_TOOLS: Readonly<Partial<Record<CliOrigin, string>>> = { npm: 'npm', bun: 'bun', pnpm: 'pnpm', yarn: 'yarn', volta: 'Volta', 'vite-plus': 'Vite+' };

/** The program has no package to install in place of this copy, so the person goes back to the tool that brought it. */
function planWithoutPackage(program: CliProgram, source: AgentCliSource): AgentCliUpdatePlan {
  const tool = PACKAGE_TOOLS[source.origin];
  return tool === undefined ? byHand(program) : manual(`it was installed with ${tool}; ${updateWith(tool, source)}`);
}

function withTool(tool: string): AgentCliUpdatePlan {
  return manual(`it was installed with ${tool}, but Moxxy cannot tell how to reach exactly this copy; update it with ${tool}`);
}

function managedBy(tool: string): AgentCliUpdatePlan {
  return manual(`it is managed by ${tool}; update it with ${tool}`);
}

function voltaPlan(name: string, folders: ToolFolders | undefined): AgentCliUpdatePlan {
  if (folders === undefined) return withTool('Volta');
  return { kind: 'run', command: 'volta', args: ['install', `${name}@latest`], env: folders.env };
}

function vitePlusPlan(name: string, folders: ToolFolders | undefined): AgentCliUpdatePlan {
  if (folders === undefined) return withTool('Vite+');
  return { kind: 'run', command: 'vp', args: ['install', '-g', `${name}@latest`] };
}

function pnpmPlan(name: string, folders: ToolFolders | undefined): AgentCliUpdatePlan {
  if (folders === undefined) return withTool('pnpm');
  const allowScripts = `--allow-build=${name}`;
  return { kind: 'run', command: 'pnpm', args: ['add', '--global', ...(folders.args ?? []), allowScripts, `${name}@latest`], env: folders.env, startIn: folders.env?.PNPM_HOME, optional: allowScripts };
}

/** From then on bun trusts only the packages named so in this folder, not its own list too; so it is told only where it must be. */
function bunPlan(name: string, folders: ToolFolders | undefined, needsInstallScript = false): AgentCliUpdatePlan {
  if (folders === undefined) return withTool('bun');
  const trust = needsInstallScript ? ['--trust'] : [];
  return { kind: 'run', command: 'bun', args: ['add', '--global', ...trust, `${name}@latest`], env: folders.env };
}

function yarnPlan(name: string, { toolFolders, globalFolder }: AgentCliSource): AgentCliUpdatePlan {
  const args = ['global', 'add', `${name}@latest`];
  if (toolFolders?.args !== undefined) return { kind: 'run', command: 'yarn', args: [...args, ...toolFolders.args], startIn: globalFolder };
  if (globalFolder === undefined) return withTool('yarn');
  return manual(`it was installed with yarn, but Moxxy cannot tell where yarn keeps its commands; update it with: yarn ${args.join(' ')} --global-folder ${pathInHint(globalFolder)}`);
}

/** The option names the one package whose install scripts may run. */
function npmPlan(name: string, prefix: string | undefined): AgentCliUpdatePlan {
  if (prefix === undefined) return withTool('npm');
  return { kind: 'run', command: 'npm', args: ['install', `${name}@latest`, '--global', '--prefix', prefix, `--allow-scripts=${name}`] };
}

/** The copies no package tool may touch, although their origin is known. */
function leftToThePerson({ npmPackage: name, legacyNpmPackages = [] }: CliProgram, source: AgentCliSource): AgentCliUpdatePlan | undefined {
  if (source.keptBy !== undefined) return managedBy(source.keptBy);
  if (source.workingFolder !== undefined) return manual(`it runs from the working folder ${source.workingFolder}; update it there`);
  if (source.project !== undefined) return inProject(source.project, source.package ?? name);
  if (name === undefined || source.package === undefined || [name, ...legacyNpmPackages].includes(source.package)) return undefined;
  return fromAnotherPackage(name, source.package, source);
}

function inProject(folder: string, name: string | undefined): AgentCliUpdatePlan {
  return manual(`it belongs to the project in ${folder}; update ${name === undefined ? 'it' : `the package ${name}`} in that project`);
}

/** Tools that bring whole programs know the copy themselves, whether or not the program has an npm package. */
function planOfWholeProgram(source: AgentCliSource): AgentCliUpdatePlan | undefined {
  switch (source.origin) {
    case 'homebrew':
      return source.homebrew === undefined ? withTool('Homebrew') : OWN;
    case 'winget':
      return source.winget === undefined ? withTool('winget') : OWN;
    case 'mise':
      return managedBy('mise');
    default:
      return undefined;
  }
}

function planOfPackage(program: CliProgram, name: string, source: AgentCliSource): AgentCliUpdatePlan {
  switch (source.origin) {
    case 'volta':
      return voltaPlan(name, source.toolFolders);
    case 'vite-plus':
      return vitePlusPlan(name, source.toolFolders);
    case 'pnpm':
      return pnpmPlan(name, source.toolFolders);
    case 'bun':
      return bunPlan(name, source.toolFolders, program.needsInstallScript);
    case 'yarn':
      return yarnPlan(name, source);
    case 'npm':
      return source.package === undefined || source.package === name ? npmPlan(name, source.npmPrefix) : OWN;
    default:
      return byHand(program);
  }
}

export function agentCliUpdatePlan(program: CliProgram, file: string, source: AgentCliSource): AgentCliUpdatePlan {
  if (source.origin === 'installer') return OWN;
  if (source.origin === 'app') return manual(`it is part of the app ${source.app ?? file}, which updates it; update that app to get a newer one`);
  const { npmPackage } = program;
  const plan = leftToThePerson(program, source) ?? planOfWholeProgram(source);
  return plan ?? (npmPackage === undefined ? planWithoutPackage(program, source) : planOfPackage(program, npmPackage, source));
}
