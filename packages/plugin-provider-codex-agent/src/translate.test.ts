import { describe, expect, it } from 'vitest';
import { shownCommand, TurnTranslator } from './translate.js';

it('labels only deltas of the Codex item announced as commentary', () => {
  const translator = new TurnTranslator();
  const item = { type: 'agentMessage', id: 'update', text: '', phase: 'commentary' };
  translator.translate('item/started', { item });
  const delta = (itemId: string) => translator.translate('item/agentMessage/delta', { itemId, delta: 'Hello' });
  expect(delta('update')).toEqual([{ type: 'text_delta', delta: 'Hello', commentary: true }]);
  expect(delta('other')).toEqual([{ type: 'text_delta', delta: 'Hello' }]);
  translator.translate('item/completed', { item: { ...item, text: 'Hello' } });
  expect(delta('update')).toEqual([{ type: 'text_delta', delta: 'Hello' }]);
});

describe("Codex's web searches", () => {
  it('signal searching on start and show the tool call once finished with the query', () => {
    const translator = new TurnTranslator();
    const started = { type: 'webSearch', id: 'ws1', query: '', action: null, results: null };
    expect(translator.translate('item/started', { item: started })).toEqual([{ type: 'activity', phase: 'searching' }]);

    const completed = { ...started, action: { type: 'search', query: 'frankfurter api v2' } };
    expect(translator.translate('item/completed', { item: completed })).toEqual([
      { type: 'tool_call', callId: 'ws1', name: 'web_search', input: { query: 'frankfurter api v2' } },
      { type: 'tool_result', callId: 'ws1', ok: true, output: '' },
    ]);
  });

  it('signals ephemeral activity on reasoning start, empty reasoning delta, and agent message start', () => {
    const translator = new TurnTranslator();
    expect(translator.translate('item/started', { item: { type: 'reasoning', id: 'r1', summary: [], content: [] } })).toEqual([
      { type: 'activity', phase: 'thinking' },
    ]);
    expect(translator.translate('item/reasoning/summaryTextDelta', { delta: '' })).toEqual([
      { type: 'activity', phase: 'thinking' },
    ]);
    expect(translator.translate('item/started', { item: { type: 'agentMessage', id: 'm1', text: '' } })).toEqual([
      { type: 'activity', phase: 'writing' },
    ]);
  });

  it('show the page Codex opened', () => {
    const translator = new TurnTranslator();
    const item = { type: 'webSearch', id: 'ws2', query: '', action: { type: 'open_page', url: 'https://frankfurter.dev/' }, results: null };
    expect(translator.translate('item/completed', { item })[0]).toEqual({
      type: 'tool_call',
      callId: 'ws2',
      name: 'web_search',
      input: { url: 'https://frankfurter.dev/' },
    });
  });
});

describe("Codex's file changes", () => {
  const change = (path: string, kind: Record<string, unknown>, diff: string) => ({ path, kind, diff });
  const completed = (id: string, changes: unknown[]) => ({ type: 'fileChange', id, status: 'completed', changes });

  it('show a change to one file as a diff, from the unified diff Codex sends', () => {
    const translator = new TurnTranslator('/repo');
    const diff = '@@ -1,2 +1,2 @@\n const host = "x";\n-const port = 5432;\n+const port = 5433;\n';
    const [, result] = translator.translate('item/completed', { item: completed('fc1', [change('/repo/src/db.ts', { type: 'update', move_path: null }, diff)]) });

    expect(result).toMatchObject({
      type: 'tool_result',
      callId: 'fc1',
      ok: true,
      output: { forModel: diff, display: { kind: 'file-diff', path: 'src/db.ts', mode: 'update', added: 1, removed: 1 } },
    });
  });

  it('name the new place of a file that moves', () => {
    const translator = new TurnTranslator('/repo');
    const moved = change('/repo/a.ts', { type: 'update', move_path: '/repo/b.ts' }, '');
    const [call] = translator.translate('item/completed', { item: completed('fc5', [moved, change('/repo/c.ts', { type: 'update', move_path: null }, '')]) });

    expect(call).toMatchObject({
      name: 'apply_patch',
      input: { changes: [{ path: '/repo/a.ts', kind: 'update', move_path: '/repo/b.ts' }, { path: '/repo/c.ts', kind: 'update' }] },
    });
  });

  it('show a new file as all added, from the content Codex sends for it', () => {
    const translator = new TurnTranslator('/repo');
    const [, result] = translator.translate('item/completed', { item: completed('fc2', [change('/repo/notes.md', { type: 'add' }, '# Notes\nport 5433\n')]) });

    expect(result).toMatchObject({ output: { display: { kind: 'file-diff', path: 'notes.md', mode: 'create', added: 2, removed: 0 } } });
  });

  it('keep a change to several files, or a deleted file, as the text Codex sends', () => {
    const translator = new TurnTranslator('/repo');
    const two = completed('fc3', [change('/repo/a.ts', { type: 'add' }, 'a\n'), change('/repo/b.ts', { type: 'add' }, 'b\n')]);
    const removed = completed('fc4', [change('/repo/old.ts', { type: 'delete' }, 'gone\n')]);

    expect(translator.translate('item/completed', { item: two })[1]).toMatchObject({ ok: true, output: 'a\n\nb\n' });
    expect(translator.translate('item/completed', { item: removed })[1]).toMatchObject({ ok: true, output: 'gone\n' });
  });
});

describe("Codex's images", () => {
  it('keep the screenshot an MCP tool returned, once, with its text', () => {
    const translator = new TurnTranslator('/repo');
    const shot = { type: 'image', data: '/9j/AAA', mimeType: 'image/jpeg', _meta: { 'codex/imageDetail': 'original' } };
    const item = {
      type: 'mcpToolCall',
      id: 'm1',
      server: 'cua_repl',
      tool: 'js',
      status: 'completed',
      arguments: { code: 'await nodeRepl.emitImage(await app.getScreenshot());', title: 'Oglądam testy w przeglądarce' },
      result: { content: [{ type: 'text', text: 'Arc, tests.html' }, shot, shot], structuredContent: null, _meta: {} },
      error: null,
    };

    expect(translator.translate('item/completed', { item })[1]).toEqual({
      type: 'tool_result',
      callId: 'm1',
      ok: true,
      output: { forModel: 'Arc, tests.html', mediaType: 'image/jpeg', base64: '/9j/AAA' },
    });
  });

  it('keep every different screenshot an MCP tool returned, each once, in order', () => {
    const translator = new TurnTranslator('/repo');
    const shot = (data: string) => ({ type: 'image', data, mimeType: 'image/jpeg' });
    const content = [{ type: 'text', text: 'Three windows' }, shot('/9j/ONE'), shot('/9j/ONE'), shot('/9j/TWO'), shot('/9j/TWO'), shot('/9j/THREE')];
    const item = { type: 'mcpToolCall', id: 'm3', server: 'cua_repl', tool: 'js', status: 'completed', arguments: {}, result: { content }, error: null };

    expect(translator.translate('item/completed', { item })[1]).toMatchObject({
      output: {
        forModel: 'Three windows',
        base64: '/9j/ONE',
        moreImages: [
          { mediaType: 'image/jpeg', base64: '/9j/TWO' },
          { mediaType: 'image/jpeg', base64: '/9j/THREE' },
        ],
      },
    });
  });

  it('keep the result of an MCP tool without an image as Codex sent it', () => {
    const translator = new TurnTranslator('/repo');
    const result = { content: [{ type: 'text', text: 'ok' }], structuredContent: null };
    const item = { type: 'mcpToolCall', id: 'm2', server: 'docs', tool: 'search', status: 'completed', arguments: {}, result, error: null };

    expect(translator.translate('item/completed', { item })[1]).toMatchObject({ ok: true, output: result });
  });

  it('show the image file Codex viewed, read from disk', () => {
    const read: string[] = [];
    const translator = new TurnTranslator('/repo', (path) => {
      read.push(path);
      return { mediaType: 'image/png', base64: 'iVBOR' };
    });

    expect(translator.translate('item/completed', { item: { type: 'imageView', id: 'v1', path: '/repo/shot.png' } })).toEqual([
      { type: 'tool_call', callId: 'v1', name: 'view_image', input: { path: '/repo/shot.png' } },
      { type: 'tool_result', callId: 'v1', ok: true, output: { forModel: '/repo/shot.png', mediaType: 'image/png', base64: 'iVBOR' } },
    ]);
    expect(read).toEqual(['/repo/shot.png']);
  });
});

describe("Codex's checklist", () => {
  it('shows each plan update as a call whose result is the whole list, with why Codex changed it', () => {
    const translator = new TurnTranslator();
    const plan = [
      { step: 'Create a.txt', status: 'completed' },
      { step: 'Create b.txt', status: 'inProgress' },
      { step: 'Create c.txt', status: 'pending' },
    ];

    const events = translator.translate('turn/plan/updated', { threadId: 't1', turnId: 'turn-1', explanation: 'a.txt is done', plan });

    expect(events).toEqual([
      { type: 'tool_call', callId: 'plan-turn-1-1', name: 'update_plan', input: { plan, explanation: 'a.txt is done' } },
      {
        type: 'tool_result',
        callId: 'plan-turn-1-1',
        ok: true,
        output: {
          forModel: '[x] Create a.txt\n[ ] Create b.txt\n[ ] Create c.txt',
          display: {
            kind: 'step-list',
            explanation: 'a.txt is done',
            steps: [
              { text: 'Create a.txt', status: 'completed' },
              { text: 'Create b.txt', status: 'in_progress' },
              { text: 'Create c.txt', status: 'pending' },
            ],
          },
        },
      },
    ]);
    expect(translator.translate('turn/plan/updated', { threadId: 't1', turnId: 'turn-1', explanation: null, plan })[0]).toMatchObject({ callId: 'plan-turn-1-2' });
  });
});

describe("Codex's commands", () => {
  // Codex sends the shell, its flag and the command as one line, every part quoted for a POSIX shell, also on Windows.
  it.each([
    ['zsh', `/bin/zsh -lc 'npm run dev'`, 'npm run dev'],
    ['one word', '/bin/bash -lc ls', 'ls'],
    ['an apostrophe', `/bin/zsh -lc "echo 'it works'"`, `echo 'it works'`],
    ['an escaped apostrophe', String.raw`/bin/zsh -lc 'echo '\''hi'\'''`, `echo 'hi'`],
    ['parts quoted in turn', `/bin/bash -lc "echo 'home is' "'$HOME'`, `echo 'home is' $HOME`],
    ['several lines', `/bin/zsh -lc 'cd app\nnpm test'`, 'cd app\nnpm test'],
    ['PowerShell', String.raw`"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command "node -e \"console.log('hi')\""`, `node -e "console.log('hi')"`],
    ['PowerShell without a profile', String.raw`"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command "Get-Content src\\app.ts"`, String.raw`Get-Content src\app.ts`],
    ['cmd', String.raw`"C:\\Windows\\System32\\cmd.exe" /c 'dir /b'`, 'dir /b'],
  ])('show without the shell that runs them: %s', (_, sent, shown) => {
    expect(shownCommand(sent)).toBe(shown);
  });

  it.each([
    ['no shell around it', 'npm test -- --run'],
    ['a script given to a shell', 'bash deploy.sh -c production'],
    ['words after the command', `/bin/zsh -lc 'echo "$1"' zsh hello`],
    ['a quote left open', `/bin/zsh -lc 'echo hi`],
    ['another program with -c', `python3 -c 'print(1)'`],
  ])('stay as sent: %s', (_, sent) => {
    expect(shownCommand(sent)).toBe(sent);
  });
});
