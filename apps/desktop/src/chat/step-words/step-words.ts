import type { LiveToolCall } from '@moxxy/chat-model';
import { shellWords } from './shell-words';
import { tensed } from './verb-tense';
import { editWords, findWords, hostOf, readWords, searchWords, shortName, words, writeWords, type StepWords } from './words';

type Input = Readonly<Record<string, unknown>>;
type Teller = (input: Input) => StepWords;

const field = (input: Input, ...keys: ReadonlyArray<string>): string => {
  for (const key of keys) {
    const value = input[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
};
const record = (value: unknown): Input => (value !== null && typeof value === 'object' ? (value as Input) : {});
const always = (now: string, done: string): Teller => {
  const told = words(now, done);
  return () => told;
};

/** A phrase the agent wrote about its own step, in the tense that fits. */
const phrased = (phrase: string): StepWords => {
  const text = shortName(phrase, 80);
  return tensed(text) ?? words(text, text);
};

const pathOf = (input: Input): string => field(input, 'file_path', 'filePath', 'notebook_path', 'path');
const forFile = (told: typeof readWords): Teller => (input) => told([pathOf(input)].filter(Boolean));

const patch: Teller = (input) => {
  const listed = Array.isArray(input.changes) ? input.changes.map((change) => field(record(change), 'path')) : [];
  const written = [...field(input, 'patchText', 'patch', 'input').matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)].map((match) => match[1] ?? '');
  return editWords([...listed, ...written].filter(Boolean));
};

const shell: Teller = (input) => {
  const description = field(input, 'description');
  return description ? phrased(description) : shellWords(field(input, 'command', 'cmd'));
};

const page = (input: Input): StepWords => {
  const host = hostOf(field(input, 'url'));
  const what = host ? `a page on ${host}` : 'a web page';
  return words(`Reading ${what}`, `Read ${what}`);
};
const webSearch: Teller = (input) => {
  const query = shortName(field(input, 'query'));
  if (!query && field(input, 'url')) return page(input);
  const what = query ? ` for “${query}”` : '';
  return words(`Searching the web${what}`, `Searched the web${what}`);
};

const skill: Teller = (input) => {
  const name = shortName(field(input, 'skill', 'name'));
  const what = name ? `the “${name}” skill` : 'a skill';
  return words(`Opening ${what}`, `Opened ${what}`);
};

const PLAN = always('Updating the plan', 'Updated the plan');
const WAIT = always('Waiting a moment', 'Waited a moment');
const TOOL_SEARCH = always('Looking for the right tool', 'Looked for the right tool');
const JOB_CHECK = always('Checking on a background job', 'Checked on a background job');
const JOB_STOP = always('Stopping a background job', 'Stopped a background job');

const TOOLS: Readonly<Record<string, Teller>> = {
  read: forFile(readWords),
  write: forFile(writeWords),
  edit: forFile(editWords),
  multiedit: forFile(editWords),
  notebookedit: forFile(editWords),
  apply_patch: patch,
  bash: shell,
  shell,
  exec_command: shell,
  terminal: shell,
  monitor: shell,
  grep: (input) => searchWords(field(input, 'pattern')),
  glob: (input) => findWords(field(input, 'pattern')),
  web_search: webSearch,
  websearch: webSearch,
  web_fetch: page,
  webfetch: page,
  view_image: (input) => {
    const name = shortName(pathOf(input).split(/[\\/]/).pop() ?? '') || 'a picture';
    return words(`Looking at ${name}`, `Looked at ${name}`);
  },
  image_generation: always('Making a picture', 'Made a picture'),
  skill,
  load_skill: skill,
  todowrite: PLAN,
  update_plan: PLAN,
  update_steps: PLAN,
  taskcreate: PLAN,
  taskupdate: PLAN,
  toolsearch: TOOL_SEARCH,
  load_tool: TOOL_SEARCH,
  find_tools: TOOL_SEARCH,
  describe_tools: TOOL_SEARCH,
  recall: always('Looking back at the conversation', 'Looked back at the conversation'),
  sleep: WAIT,
  wait: always('Waiting for a background job', 'Waited for a background job'),
  bashoutput: JOB_CHECK,
  taskoutput: JOB_CHECK,
  stopjob: JOB_STOP,
  taskstop: JOB_STOP,
  killshell: JOB_STOP,
};

/** What is done to a part of a page, and how it reads when the part has no name. */
const onElement = (now: string, done: string, unnamed: string): Teller => (input) => {
  const element = shortName(field(input, 'element'));
  const what = element ? `“${element}”` : unnamed;
  return words(`${now} ${what}`, `${done} ${what}`);
};
const opening: Teller = (input) => {
  const what = hostOf(field(input, 'url')) || 'a page';
  return words(`Opening ${what}`, `Opened ${what}`);
};
const READ_PAGE = always('Reading the page', 'Read the page');
const CAPTURE = always('Taking a look at the page', 'Took a look at the page');
const TAB_ACTIONS: Readonly<Record<string, Teller>> = {
  list: always('Checking open tabs', 'Reviewed open tabs'),
  select: always('Switching tabs', 'Switched tabs'),
  close: always('Closing the tab', 'Closed the tab'),
  new: opening,
};
const HISTORY_ACTIONS: Readonly<Record<string, Teller>> = {
  back: always('Going back to the previous page', 'Returned to the previous page'),
  forward: always('Going forward to the next page', 'Moved to the next page'),
  reload: always('Reloading the page', 'Reloaded the page'),
};
const SESSION_ACTIONS: Readonly<Record<string, Teller>> = {
  text: READ_PAGE,
  html: always('Inspecting the page', 'Inspected the page'),
  screenshot: CAPTURE,
  url: always('Checking the page address', 'Checked the page address'),
  eval: always('Running a page action', 'Ran a page action'),
  click: always('Clicking on the page', 'Clicked on the page'),
  fill: always('Filling in a field', 'Filled in a field'),
  goto: opening,
};
const BROWSER_OTHER = always('Working in the browser', 'Worked in the browser');
const byAction = (actions: Readonly<Record<string, Teller>>): Teller => (input) => (actions[field(input, 'action')] ?? BROWSER_OTHER)(input);
const goal: Teller = (input) => {
  const told = field(input, 'goal');
  return told ? phrased(told) : BROWSER_OTHER(input);
};
const BROWSER: Readonly<Record<string, Teller>> = {
  snapshot: READ_PAGE,
  find: (input) => {
    const query = shortName(field(input, 'query'));
    const what = query ? `“${query}”` : 'a part of the page';
    return words(`Looking for ${what}`, `Looked for ${what}`);
  },
  click: onElement('Clicking', 'Clicked', 'on the page'),
  type: onElement('Typing into', 'Typed into', 'a field'),
  select: onElement('Choosing in', 'Chose in', 'a list'),
  hover: onElement('Pointing at', 'Pointed at', 'the page'),
  point: onElement('Pointing at', 'Pointed at', 'the page'),
  upload: onElement('Uploading to', 'Uploaded to', 'a field'),
  key: always('Pressing a key', 'Pressed a key'),
  scroll: always('Scrolling the page', 'Scrolled the page'),
  capture: CAPTURE,
  wait: always('Waiting for the page', 'Waited for the page'),
  diagnostics: always('Checking the page for problems', 'Checked the page for problems'),
  navigate: opening,
  history: byAction(HISTORY_ACTIONS),
  tabs: byAction(TAB_ACTIONS),
  session: (input) => {
    const action = record(input.action);
    return (SESSION_ACTIONS[field(action, 'kind')] ?? BROWSER_OTHER)(action);
  },
  run: goal,
};

const inApp = (now: string, done: string): Teller => (input) => {
  // A bundle id ends in the app's name.
  const app = shortName(field(input, 'app').replace(/^(?:[\w-]+\.){2,}(?=[\w-]+$)/, '')) || 'the app';
  return words(`${now} ${app}`, `${done} ${app}`);
};
const APP_OTHER = inApp('Working in', 'Worked in');
const COMPUTER: Readonly<Record<string, Teller>> = {
  get_app_state: inApp('Checking', 'Checked'),
  zoom: inApp('Looking closer at', 'Looked closer at'),
  click: inApp('Clicking in', 'Clicked in'),
  drag: inApp('Dragging in', 'Dragged in'),
  type_text: inApp('Typing in', 'Typed in'),
  set_value: inApp('Filling in a field in', 'Filled in a field in'),
  press_key: inApp('Pressing keys in', 'Pressed keys in'),
  scroll: inApp('Scrolling in', 'Scrolled in'),
  request_access: always('Asking for access to an app', 'Asked for access to an app'),
  run: (input) => (field(input, 'goal') ? goal(input) : APP_OTHER(input)),
};

/** The service and the tool of `mcp__<service>__<tool>`; Moxxy's own tools have no service to name. */
function serviceOf(name: string): { readonly service: string; readonly tool: string } {
  const parts = name.split('__');
  const last = parts.at(-1) ?? '';
  const [nested, ...rest] = parts.length > 2 ? last.split('.') : [last];
  const tool = rest.length > 0 ? rest.join(' ') : last;
  const server = rest.length > 0 ? nested ?? '' : parts.length > 2 ? parts.slice(1, -1).join(' ') : '';
  const service = shortName(server.replace(/^claude_ai_/, '').replace(/[_-]+/g, ' ').trim(), 32);
  return { service: service === 'moxxy' ? '' : service.charAt(0).toUpperCase() + service.slice(1), tool };
}

/** A tool nobody wrote words for: its own name read as a phrase, never its input. */
function namedTool(name: string): StepWords {
  const { service, tool } = serviceOf(name);
  // Not a name but a line with a path or a query in it: that belongs in the details.
  if (tool && !/^[\w -]+$/.test(tool)) return words('Using a tool', 'Used a tool');
  const label = shortName(tool.replace(/[_-]+/g, ' ').trim());
  const prefix = `${service.toLowerCase()} `;
  const phrase = service && label.toLowerCase().startsWith(prefix) ? label.slice(prefix.length) : label;
  if (!phrase) return words('Working', 'Worked');
  const where = service ? ` in ${service}` : '';
  const told = tensed(phrase);
  return told ? words(told.now + where, told.done + where) : words(`Using ${phrase}${where}`, `Used ${phrase}${where}`);
}

/** Antigravity titles a file step "File <path>" and a search "<query> on Web": their input says what they are. */
function titledStep(name: string, input: Input): StepWords | undefined {
  if (/^File /.test(name)) {
    const told = 'Content' in input ? writeWords : 'Edits' in input || 'Replacement' in input ? editWords : readWords;
    return told([field(input, 'Path')].filter(Boolean));
  }
  return / on Web$/.test(name) ? webSearch(input) : undefined;
}

/**
 * One step of any agent as a person would tell it: "Reading store.ts" while it
 * runs, "Read store.ts" once done. It names files, apps, sites and searches by
 * their short names; typed text, addresses past the host, scripts and command
 * arguments stay in the details. `declared` are the words a tool brings itself.
 */
export function stepWords(name: string, input: unknown, declared?: LiveToolCall['compact']): StepWords {
  const args = record(input);
  const title = field(args, 'title');
  if (title) return phrased(title);
  // An agent can title a tool "Run <tool>".
  const tool = (name.split('__').at(-1) ?? '').replace(/^Run (?=\w+$)/, '');
  const key = tool.toLowerCase();
  const known = TOOLS[key]
    ?? (key.startsWith('browser_') ? BROWSER[key.slice(8)] : undefined)
    ?? (key.startsWith('computer_') ? COMPUTER[key.slice(9)] : undefined);
  if (known) return known(args);
  const titled = titledStep(name, args);
  if (titled) return titled;
  if (declared) return phrased(`${declared.verb} 1 ${declared.noun.one}`);
  if (key.startsWith('browser_')) return BROWSER_OTHER(args);
  if (key.startsWith('computer_')) return APP_OTHER(args);
  return namedTool(name.replace(/^Run (?=\w+$)/, ''));
}
