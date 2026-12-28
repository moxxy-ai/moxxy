import { editWords, findWords, hostOf, readWords, searchWords, shortName, words, writeWords, type StepWords } from './words';

/** What a script, a subcommand or a program of this name is run for. */
const PURPOSES: ReadonlyArray<readonly [name: RegExp, what: StepWords]> = [
  [/^(?:tests?|e2e|vitest|jest|mocha|pytest|ctest|tox|rspec|phpunit)(?:[:.-]|$)/, words('Running the tests', 'Ran the tests')],
  [/^(?:typecheck|type-check|types|tsc|mypy|pyright)(?:[:.-]|$)/, words('Checking the types', 'Checked the types')],
  [/^(?:lint|eslint|oxlint|biome|clippy|ruff|stylelint)(?:[:.-]|$)/, words('Checking the code style', 'Checked the code style')],
  [/^(?:format|fmt|prettier)(?:[:.-]|$)/, words('Formatting the code', 'Formatted the code')],
  [/^(?:build|rebuild|compile|bundle|tsup|webpack|rollup)(?:[:.-]|$)/, words('Building the project', 'Built the project')],
  [/^(?:install|i|ci|add)$/, words('Installing packages', 'Installed packages')],
  [/^(?:dev|start|serve|preview)(?:[:.-]|$)/, words('Starting the app', 'Started the app')],
];

const purposeOf = (name: string | undefined): StepWords | undefined => PURPOSES.find(([pattern]) => name && pattern.test(name))?.[1];

const CHANGES = words('Checking what changed', 'Checked what changed');
const HISTORY = words('Looking at the git history', 'Looked at the git history');
const REPOSITORY = words('Checking the repository', 'Checked the repository');
const GIT: Record<string, StepWords> = {
  status: CHANGES,
  diff: CHANGES,
  log: HISTORY,
  show: HISTORY,
  blame: HISTORY,
  add: words('Staging the changes', 'Staged the changes'),
  commit: words('Committing the changes', 'Committed the changes'),
  push: words('Pushing the commits', 'Pushed the commits'),
  pull: words('Getting the latest changes', 'Got the latest changes'),
  fetch: words('Getting the latest changes', 'Got the latest changes'),
  clone: words('Cloning a repository', 'Cloned a repository'),
};
for (const action of ['rev-parse', 'rev-list', 'ls-files', 'ls-remote', 'ls-tree', 'remote', 'describe', 'merge-base', 'check-ignore']) GIT[action] = REPOSITORY;
const GIT_OTHER = words('Working in git', 'Worked in git');

const FOLDERS = words('Looking through the folders', 'Looked through the folders');
const RUNNING = words('Checking what is running', 'Checked what is running');
const COPIED = words('Copying files', 'Copied files');
const MEDIA = words('Working with media files', 'Worked with media files');
const PROGRAMS: Readonly<Record<string, StepWords>> = {
  ls: FOLDERS, tree: FOLDERS, du: FOLDERS, stat: FOLDERS, wc: words('Counting lines', 'Counted lines'),
  ps: RUNNING, pgrep: RUNNING, lsof: RUNNING,
  kill: words('Stopping a process', 'Stopped a process'), pkill: words('Stopping a process', 'Stopped a process'),
  mkdir: words('Making a folder', 'Made a folder'),
  cp: COPIED, rsync: COPIED,
  mv: words('Moving files', 'Moved files'),
  rm: words('Removing files', 'Removed files'),
  sleep: words('Waiting a moment', 'Waited a moment'), wait: words('Waiting a moment', 'Waited a moment'),
  df: words('Checking the disk space', 'Checked the disk space'),
  screencapture: words('Taking a screenshot', 'Took a screenshot'),
  ffmpeg: MEDIA, ffprobe: MEDIA, sips: MEDIA,
  gh: words('Working with GitHub', 'Worked with GitHub'),
  docker: words('Working with Docker', 'Worked with Docker'),
};

const READERS = new Set(['cat', 'head', 'tail', 'less', 'bat', 'nl']);
const SEARCHERS = new Set(['rg', 'grep', 'egrep', 'fgrep', 'ag', 'ack']);
/** Programs that run something else: a script of the project, a package, a target. */
const RUNNERS = new Set(['npm', 'pnpm', 'yarn', 'bun', 'npx', 'bunx', 'pnpx', 'make', 'cargo', 'go', 'turbo', 'nx', 'just', 'gradle', 'mvn', 'dotnet', 'swift', 'deno', 'uv', 'uvx', 'poetry', 'playwright']);
const RUN_WORDS = new Set([...RUNNERS, 'run', 'exec', 'x', 'dlx', 'tool']);
const SHELLS = new Set(['bash', 'sh', 'zsh']);
const INTERPRETERS = new Set(['node', 'tsx', 'python', 'python3', 'ruby', 'perl', 'php', 'osascript', ...SHELLS]);
const SCRIPT = words('Running a short script', 'Ran a short script');
/** The shell's own words, and programs that only pass text along: nothing worth telling. */
const SILENT = new Set(['cd', 'echo', 'printf', 'export', 'set', 'unset', 'true', 'false', ':', 'umask', 'source', '.', 'pwd', 'date', 'exit', 'for', 'case', 'esac', 'done', 'fi', 'break', 'continue', 'return', 'test', '[', '[[', 'read', 'trap', 'local', 'which', 'mktemp', 'command', 'type', '}', ')']);
/** Words that stand before the program they start. */
const LEADING = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '!', 'time', 'sudo', 'env', 'nohup', 'exec', '{', '(']);
/** Steps that only look or wait: a chain is told by what it does besides them. */
const QUIET = new Set([
  'ls', 'tree', 'du', 'stat', 'wc', 'find', 'fd', 'ps', 'pgrep', 'lsof', 'mkdir', 'sleep', 'wait', 'curl', 'wget', 'sed', ...READERS, ...SEARCHERS,
  ...['grep', 'branch', ...Object.keys(GIT).filter((action) => [CHANGES, HISTORY, REPOSITORY].includes(GIT[action] ?? GIT_OTHER))].map((action) => `git ${action}`),
]);
/** How much of a command is read: its start says what it is for, and a script inside it can be very long. */
const COMMAND_MAX = 50_000;

/** Split a command line into simple commands of words. Quoted text stays one word; the consumers of a pipe are left out. */
function commandsOf(line: string): string[][] {
  const text = line
    // The body of a heredoc is a file or a script, not commands.
    .replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?(?:\n\s*\2(?=\n|$)|$)/g, ' <<$2 $3\n')
    .replace(/\\\n/g, ' ');
  const commands: string[][] = [];
  let current: string[] = [];
  let piped = false;
  const end = (nextPiped: boolean): void => {
    if (current.length > 0 && !piped) commands.push(current);
    current = [];
    piped = nextPiped;
  };
  for (const [token] of text.matchAll(/(?:"(?:\\.|[^"\\])*"|'[^']*'|\\.|[^\s"'\\;|&]|(?<=>)&|&(?=>))+|&&|\|\||[;|&\n]|["']/g)) {
    if (token === '|') end(true);
    else if (/^(?:&&|\|\||[;&\n])$/.test(token)) end(false);
    else current.push(token);
  }
  end(false);
  return commands;
}

/** A word as the program gets it, without the shell's quotes. */
const bare = (word: string): string =>
  word.replace(/'([^']*)'|"((?:\\.|[^"\\])*)"|\\(.)/gs, (_, single?: string, double?: string, escaped?: string) =>
    single ?? double?.replace(/\\(["\\$`\n])/g, '$1') ?? escaped ?? '');
const isFlag = (word: string): boolean => /^-/.test(word);
const isRedirect = (word: string): boolean => /^(?:\d?&?>|<)/.test(word);

/** Arguments without flags and redirections. `valued` are the flags that take the word after them. */
function plainArgs(args: ReadonlyArray<string>, valued: RegExp): string[] {
  const out: string[] = [];
  for (let at = 0; at < args.length; at++) {
    const word = args[at] ?? '';
    if (isRedirect(word)) {
      if (/^(?:\d?&?>>?|<)$/.test(word)) at++;
    } else if (isFlag(word)) {
      if (valued.test(word)) at++;
    } else out.push(bare(word));
  }
  return out;
}

/** The file a command's output is written to with `>`. */
function outputFile(args: ReadonlyArray<string>): string | undefined {
  const at = args.findIndex((word) => /^>>?/.test(word));
  if (at < 0) return undefined;
  const file = bare((args[at] ?? '').replace(/^>>?/, '') || (args[at + 1] ?? ''));
  return file && !file.startsWith('/dev/') && !file.startsWith('&') ? file : undefined;
}

/** A path with a shell variable names nothing a person knows. */
const named = (paths: ReadonlyArray<string>): string[] => paths.filter((path) => !/[$*`]/.test(path));
const readFiles = (paths: ReadonlyArray<string>): StepWords =>
  named(paths).length > 0 ? readWords(named(paths)) : words('Reading files', 'Read files');

interface ShellStep {
  readonly program: string;
  readonly what: StepWords;
}

function simpleCommand(command: ReadonlyArray<string>): ShellStep | null {
  let at = 0;
  let started = '';
  for (; at < command.length; at++) {
    const word = command[at] ?? '';
    // `name=$(program …)` runs the program inside.
    started = /^\w+="?\$\((.+)$/s.exec(word)?.[1] ?? '';
    if (started) break;
    if (word === 'timeout' || word === 'gtimeout') at++;
    else if (!LEADING.has(word) && !/^\w+=/.test(word) && !(at > 0 && isFlag(word))) break;
  }
  const program = bare(started || (command[at] ?? '')).replace(/^[({]+/, '').split('/').pop() ?? '';
  const args = command.slice(at + 1);
  const written = program === 'cat' || program === 'echo' || program === 'printf' || program === 'tee' ? outputFile(args) : undefined;
  if (written) return { program: 'write', what: writeWords([written]) };
  if (!/^[\w.+-]+$/.test(program) || SILENT.has(program)) return null;
  const told = (what: StepWords) => ({ program, what });

  if (READERS.has(program)) {
    const files = plainArgs(args, program === 'head' || program === 'tail' ? /^-[nc]$/ : /^$/);
    return files.length > 0 ? told(readFiles(files)) : null;
  }
  if (program === 'sed') {
    const [script, ...files] = plainArgs(args.filter((word) => word !== "''" && word !== '""'), /^-[ef]$/);
    const paths = args.some((word) => /^-[ef]$/.test(word)) && script ? [script, ...files] : files;
    if (args.some((word) => /^-\w*i|^--in-place/.test(word))) return { program: 'edit', what: editWords(named(paths)) };
    return paths.length > 0 ? told(readFiles(paths)) : null;
  }
  if (SEARCHERS.has(program)) return told(searchWords(patternOf(args)));
  if (program === 'find' || program === 'fd') {
    const name = args.findIndex((word) => word === '-name' || word === '-iname');
    return told(findWords(name < 0 ? '' : bare(args[name + 1] ?? '')));
  }
  if (program === 'git') {
    const [action = '', ...rest] = plainArgs(args, /^-[Cc]$/);
    return { program: `git ${action}`, what: action === 'grep' ? searchWords(rest[0] ?? '') : GIT[action] ?? GIT_OTHER };
  }
  if (program === 'curl' || program === 'wget') {
    const host = args.map((word) => hostOf(bare(word))).find(Boolean) ?? 'a web address';
    return told(words(`Contacting ${host}`, `Contacted ${host}`));
  }
  if (SHELLS.has(program)) {
    const inline = args.findIndex((word) => /^-[a-z]*c$/.test(word));
    if (inline >= 0) return stepOf(bare(args[inline + 1] ?? ''));
  }
  if (INTERPRETERS.has(program)) {
    const module = args.indexOf('-m');
    const [file] = args.some((word) => /^-[ec]$|^--eval$|^-$/.test(word)) ? [] : plainArgs(args, /^(?:-m|-r|--import|--require|--loader)$/);
    const purpose = module < 0 ? undefined : purposeOf(args[module + 1]);
    return told(purpose ?? (file && named([file]).length > 0 ? running(file) : SCRIPT));
  }
  if (RUNNERS.has(program)) {
    const [task] = plainArgs(args, /^(?:--filter|-F|-C|--dir|--prefix|-w|--workspace|-p|--package)$/).filter((word) => !RUN_WORDS.has(word));
    return told(purposeOf(task) ?? running(program, task));
  }
  return told(purposeOf(program) ?? PROGRAMS[program] ?? running(program));
}

const NAME = /^[\w@][\w.:@+-]*$/;

/** Runs something by its file name; what does not read as a name is a script written on the spot. */
function running(path: string, task = ''): StepWords {
  const name = path.split('/').pop() ?? '';
  if (!NAME.test(name)) return SCRIPT;
  const what = shortName(NAME.test(task) ? `${name} ${task}` : name);
  return words(`Running ${what}`, `Ran ${what}`);
}

function patternOf(args: ReadonlyArray<string>): string {
  const explicit = args.findIndex((word) => word === '-e' || word === '--regexp');
  return explicit >= 0 ? bare(args[explicit + 1] ?? '') : plainArgs(args, /^(?:-[ABCgtTm]|--glob|--type|--max-count|--context)$/)[0] ?? '';
}

/** The whole line handed to another shell as one quoted word, the way some agents run every command. */
const WRAPPED = /^\S*\b(?:ba|z)?sh -\w*c ((?:'[^']*'|"(?:\\.|[^"\\])*"|\\.)+)$/s;

/** The step a command line is told by: the first that does more than look, else the first. */
function stepOf(line: string): ShellStep | null {
  const inner = WRAPPED.exec(line)?.[1];
  if (inner) return stepOf(bare(inner));
  const steps = commandsOf(line.slice(0, COMMAND_MAX)).flatMap((simple) => simpleCommand(simple) ?? []);
  return steps.find(({ program }) => !QUIET.has(program)) ?? steps[0] ?? null;
}

/** A shell command as a person would tell it: what it is for, never its text. */
export function shellWords(command: string): StepWords {
  return stepOf(command)?.what ?? words('Running a command', 'Ran a command');
}
