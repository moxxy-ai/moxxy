import { describe, expect, it } from 'vitest';
import { stepWords } from './step-words';

const now = (name: string, input: unknown = {}): string => stepWords(name, input).now;
const done = (name: string, input: unknown = {}): string => stepWords(name, input).done;

describe('a step in words', () => {
  it('names the file or app, in the right tense, without the typed text or the parent directory', () => {
    expect(done('Read', { file_path: '/private/folder/notes.md' })).toBe('Read notes.md');
    expect(now('Read', { file_path: 'long-folder/'.repeat(12) + 'report.md' })).toBe('Reading report.md');
    expect(now('Edit', { filePath: 'C:\\work\\notes.txt' })).toBe('Editing notes.txt');
    expect(done('Write', { file_path: 'a/b.ts', content: 'secret' })).toBe('Wrote b.ts');
    expect(now('mcp__moxxy__computer_type_text', { app: 'Notes', text: 'private' })).toBe('Typing in Notes');
    expect(done('computer_get_app_state', { app: 'Calendar' })).toBe('Checked Calendar');
    expect(now('computer_press_key', { app: 'Notes', key: 'a' })).toBe('Pressing keys in Notes');
    expect(now('view_image', { path: '/private/shot.png' })).toBe('Looking at shot.png');
  });

  it('says a patch by the files it changes, in the shape of each agent', () => {
    expect(now('apply_patch', { changes: [{ path: 'src/a.ts', kind: 'update' }] })).toBe('Editing a.ts');
    expect(done('apply_patch', { changes: [{ path: 'src/a.ts' }, { path: 'src/b.ts' }] })).toBe('Edited 2 files');
    expect(now('apply_patch', { patchText: '*** Begin Patch\n*** Update File: src/c.ts\n@@\n-a\n+b\n*** End Patch' })).toBe('Editing c.ts');
    expect(now('apply_patch', {})).toBe('Editing a file');
  });

  it('reads the steps an agent titles with a whole path or query', () => {
    expect(now('File /private/app/src/a.ts', { Path: '/private/app/src/a.ts', StartLine: 1 })).toBe('Reading a.ts');
    expect(now('File /private/app/src/a.ts', { Path: '/private/app/src/a.ts', Edits: [] })).toBe('Editing a.ts');
    expect(done('File /private/app/src/a.ts', { Path: '/private/app/src/a.ts', Target: 'a', Replacement: 'b' })).toBe('Edited a.ts');
    expect(now('"electron 40" on Web', { query: 'electron 40' })).toBe('Searching the web for “electron 40”');
    expect(now('Look into /private/app')).toBe('Using a tool');
  });

  it('calls an app by its name, not by its bundle id', () => {
    expect(now('computer_click', { app: 'com.example-corp.Viewer' })).toBe('Clicking in Viewer');
  });

  it('puts the agent’s own description of a command in the right tense', () => {
    expect(now('Bash', { command: 'pnpm test', description: 'Run the desktop tests' })).toBe('Running the desktop tests');
    expect(done('Bash', { command: 'pnpm test', description: 'Run the desktop tests' })).toBe('Ran the desktop tests');
    expect(now('Bash', { command: 'x', description: 'Checking the desktop tests' })).toBe('Checking the desktop tests');
    expect(done('Bash', { command: 'x', description: 'Checking the desktop tests' })).toBe('Checked the desktop tests');
    expect(done('Bash', { command: 'x', description: 'Build and run the app' })).toBe('Built and ran the app');
    // After "and" these are things, not verbs.
    expect(done('Bash', { command: 'x', description: 'Print source and test files' })).toBe('Printed source and test files');
    expect(now('Bash', { command: 'x', description: 'Check lint and build output' })).toBe('Checking lint and build output');
    // Words it cannot put in a tense stay as the agent wrote them.
    expect(done('Bash', { command: 'x', description: 'Check status and list open files' })).toBe('Check status and list open files');
    expect(done('Bash', { command: 'x', description: 'Sprawdź testy' })).toBe('Sprawdź testy');
  });

  it('reads the command itself where the agent gives no description', () => {
    expect(now('Bash', { command: 'git status', cwd: '/private' })).toBe('Checking what changed');
    expect(now('exec_command', { cmd: 'cat src/a.ts' })).toBe('Reading a.ts');
    expect(now('terminal', { command: 'pnpm build' })).toBe('Building the project');
  });

  it('says a search by its words', () => {
    expect(now('Grep', { pattern: 'useChat', path: '/private' })).toBe('Searching for “useChat”');
    expect(now('Grep', { pattern: '(a|b)+\\s' })).toBe('Searching the files');
    expect(now('Glob', { pattern: '**/*.txt' })).toBe('Looking for .txt files');
    expect(done('Glob', { pattern: 'src/**/tsconfig.json' })).toBe('Looked for tsconfig.json');
    expect(now('web_search', { query: 'electron 40 release notes' })).toBe('Searching the web for “electron 40 release notes”');
    expect(now('web_search', { query: '' })).toBe('Searching the web');
    expect(done('web_search', { url: 'https://example.com/a?token=x' })).toBe('Read a page on example.com');
    expect(now('web_fetch', { url: 'https://user:pw@example.com/a?token=x' })).toBe('Reading a page on example.com');
  });

  it('describes browser steps without the raw command', () => {
    expect(now('browser_snapshot')).toBe('Reading the page');
    expect(now('mcp__moxxy__browser_click', { uid: '33' })).toBe('Clicking on the page');
    expect(done('browser_click', { element: 'Sign in' })).toBe('Clicked “Sign in”');
    expect(now('browser_type', { element: 'Search box', text: 'private' })).toBe('Typing into “Search box”');
    expect(now('browser_navigate', { url: 'https://name:pw@example.com/a?token=private' })).toBe('Opening example.com');
    expect(done('browser_tabs', { action: 'list' })).toBe('Reviewed open tabs');
    expect(now('browser_session', { expression: 'document.body' })).toBe('Working in the browser');
    expect(done('browser_run', { goal: 'Open the settings', steps: [] })).toBe('Opened the settings');
  });

  it('says a tool of a connected service by what it does and where', () => {
    expect(now('mcp__linear__list_issues', { query: 'x' })).toBe('Listing issues in Linear');
    expect(done('mcp__claude_ai_Firecrawl__firecrawl_search')).toBe('Searched in Firecrawl');
    expect(now('mcp__codex_apps__github.get_pr_info')).toBe('Getting pr info in Github');
    expect(now('mcp__catalog__add_item', { description: 'Body entered by the user' })).toBe('Adding item in Catalog');
    expect(now('mcp__weather__forecast')).toBe('Using forecast in Weather');
    expect(now('mcp__moxxy__webhook_status')).toBe('Using webhook status');
    expect(now('Run manage_task')).toBe('Managing task');
  });

  it('has plain words for the agent’s own housekeeping', () => {
    for (const name of ['TodoWrite', 'update_plan', 'TaskUpdate', 'Run update_steps']) expect(now(name)).toBe('Updating the plan');
    expect(now('Skill', { skill: 'release-notes' })).toBe('Opening the “release-notes” skill');
    expect(now('load_skill', { name: 'browser' })).toBe('Opening the “browser” skill');
    expect(now('ToolSearch', { query: 'x' })).toBe('Looking for the right tool');
    expect(done('recall', { query: 'x' })).toBe('Looked back at the conversation');
    expect(now('Sleep', { ms: 5 })).toBe('Waiting a moment');
    expect(now('image_generation', { prompt: 'private' })).toBe('Making a picture');
  });

  it('uses the words a tool declares when it knows none better', () => {
    const declared = { verb: 'Reading', noun: { one: 'invoice', other: 'invoices' } };
    expect(stepWords('invoice_fetcher', {}, declared).now).toBe('Reading 1 invoice');
    expect(stepWords('invoice_fetcher', {}, declared).done).toBe('Read 1 invoice');
  });

  it('keeps one short line of whatever an agent sends', () => {
    expect(now('Bash', { command: 'x', description: 'Run\nthe\ttests' })).toBe('Running the tests');
    expect(now('Bash', { command: 'x', description: 'y'.repeat(300) }).length).toBeLessThanOrEqual(81);
    expect(now('', null)).toBe('Working');
    expect(now('Read', 'not an object')).toBe('Reading a file');
  });
});
