import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asToolCallId, createSessionGrants } from '@moxxy/sdk';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { describePermissionRequest, previewToolInput } from './PermissionDialog.js';

describe('previewToolInput — redacts secret-named fields before display', () => {
  it('masks common secret keys instead of echoing them verbatim', () => {
    const out = previewToolInput({
      apiKey: 'sk-live-DEADBEEF',
      token: 'ghp_supersecret',
      password: 'hunter2',
      url: 'https://example.com',
    });
    expect(out).not.toContain('sk-live-DEADBEEF');
    expect(out).not.toContain('ghp_supersecret');
    expect(out).not.toContain('hunter2');
    // Non-secret fields are preserved.
    expect(out).toContain('https://example.com');
    expect(out).toContain('[redacted]');
  });

  it('matches case-insensitively and hyphen/underscore variants', () => {
    const out = previewToolInput({
      API_KEY: 'a',
      'access-key': 'b',
      Authorization: 'Bearer xyz',
      privateKey: 'c',
    });
    expect(out).not.toContain('Bearer xyz');
    expect(out).not.toMatch(/"a"|"b"|"c"/);
  });

  it('redacts secrets nested inside objects', () => {
    const out = previewToolInput({ headers: { authorization: 'Bearer leaky' } });
    expect(out).not.toContain('Bearer leaky');
    expect(out).toContain('[redacted]');
  });

  it('caps length at 200 chars', () => {
    const out = previewToolInput({ blob: 'x'.repeat(1000) });
    expect(out.length).toBeLessThanOrEqual(200);
  });

  it('never throws on a circular / unserializable input', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => previewToolInput(circular)).not.toThrow();
    expect(previewToolInput(circular)).toBe('[unserializable]');
  });

  it('does not blow the stack on a pathologically deep input', () => {
    let deep: Record<string, unknown> = { secret: 'x' };
    for (let i = 0; i < 10000; i += 1) deep = { nested: deep };
    expect(() => previewToolInput(deep)).not.toThrow();
  });
});

describe('describePermissionRequest — consequence-first copy', () => {
  const ctx = { sessionId: 's', toolDescription: 'Optional action' };

  it('describes shell approval without exposing permission jargon', () => {
    const result = describePermissionRequest(
      {
        callId: asToolCallId('c1'),
        name: 'Bash',
        input: { command: 'pnpm test', cwd: '/repo' },
      },
      ctx,
      '/repo',
    );
    expect(result.title).toBe('Run this command?');
    expect(result.target).toBe('pnpm test');
    expect(result.sessionScope.inputKeys).toEqual(['command', 'cwd']);
  });

  it('makes the workspace boundary explicit for external reads', () => {
    const result = describePermissionRequest(
      {
        callId: asToolCallId('c2'),
        name: 'Read',
        input: { file_path: '/tmp/private.txt' },
      },
      ctx,
      '/repo',
    );
    expect(result.title).toBe('Access outside this workspace?');
    expect(result.impact).toContain('repo');
    expect(result.target).toBe('/tmp/private.txt');
  });

  it.each([
    ['an agent', 'path'],
    ['Moxxy', 'cwd'],
  ])('names the folder %s wants to search, and an answer for this run covers that folder only', (_who, key) => {
    const search = (folder: string) => ({ callId: asToolCallId(folder), name: 'Grep', input: { pattern: 'key', [key]: folder } });

    const result = describePermissionRequest(search('/etc'), ctx, '/repo');
    expect(result.title).toBe('Access outside this workspace?');
    expect(result.target).toBe('/etc');

    const grants = createSessionGrants();
    grants.remember(search('/etc'), { mode: 'allow_session', sessionScope: result.sessionScope }, ctx);
    expect(grants.covers(search('/etc'))).toBe(true);
    expect(grants.covers(search('/home'))).toBe(false);
  });

  it("says so of Moxxy's own Read, which asks only outside, also where a link in the workspace leads", () => {
    const own = { ...ctx, toolPermission: { action: 'allow' as const, workspace: { pathInputs: [{ key: 'file_path' }] } } };
    const result = describePermissionRequest(
      { callId: asToolCallId('c7'), name: 'Read', input: { file_path: '/repo/link/passwd' } },
      own,
      '/repo',
    );
    expect(result.title).toBe('Access outside this workspace?');
  });

  it('sees through a relative path that leaves the workspace', () => {
    const result = describePermissionRequest(
      { callId: asToolCallId('c6'), name: 'Read', input: { file_path: '../other/notes.txt' } },
      ctx,
      '/repo',
    );
    expect(result.title).toBe('Access outside this workspace?');
  });

  it.each([
    ['its own description', 'Apply the patch', 'Apply the patch'],
    ['what wants to happen when it has none', undefined, 'Moxxy wants to use apply_patch.'],
    ['the same instead of an empty line when its description says nothing', ' \n', 'Moxxy wants to use apply_patch.'],
  ])('says of any other tool %s', (_what, toolDescription, action) => {
    const result = describePermissionRequest(
      { callId: asToolCallId('c4'), name: 'apply_patch', input: {} },
      { sessionId: 's', ...(toolDescription !== undefined ? { toolDescription } : {}) },
      '/repo',
    );
    expect(result.action).toBe(action);
  });
});

describe("describePermissionRequest: where an agent's call leads", () => {
  const agents = { sessionId: 's', toolPermission: { action: 'prompt' as const } };
  let folder: string;
  let repo: string;

  /** The card for an agent's own tool; `at` is a place in the workspace. */
  const ask = (name: string, key: string, at: string) =>
    describePermissionRequest({ callId: asToolCallId('c8'), name, input: { [key]: path.join(repo, at) } }, agents, repo);

  beforeAll(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'moxxy-permission-dialog-'));
    repo = path.join(folder, 'repo');
    await mkdir(path.join(repo, 'src'), { recursive: true });
    await mkdir(path.join(folder, 'private'));
    await writeFile(path.join(repo, 'src', 'app.ts'), '');
    await writeFile(path.join(folder, 'private', 'key.txt'), '');
    await symlink(path.join(repo, 'src'), path.join(repo, 'code'), 'junction');
    await symlink(path.join(folder, 'private'), path.join(repo, 'shared'), 'junction');
    await symlink(path.join(folder, 'gone'), path.join(repo, 'broken'), 'junction');
  });

  afterAll(() => removeDir(folder));

  it.each([
    ['Read', 'file_path', path.join('src', 'app.ts'), 'Read this file?'],
    ['Read', 'file_path', path.join('code', 'app.ts'), 'Read this file?'],
    ['Grep', 'path', 'src', 'Search files here?'],
    ['Glob', 'path', 'code', 'List files here?'],
  ])('%s of %s %s stays in the workspace', (name, key, at, title) => {
    const card = ask(name, key, at);
    expect(card.title).toBe(title);
    expect(card.target).toBe(at);
    expect(card.impact).toBe('This only reads. Nothing on disk changes.');
  });

  it('takes a search that names no folder for one of the workspace', () => {
    const card = describePermissionRequest({ callId: asToolCallId('c9'), name: 'Glob', input: { pattern: '*.ts' } }, agents, repo);
    expect(card.title).toBe('List files here?');
    expect(card.target).toBe('.');
  });

  it.each([
    ['Read', 'file_path', path.join('shared', 'key.txt'), 'a link leads out'],
    ['Grep', 'path', 'shared', 'a link leads out'],
    ['Glob', 'path', 'shared', 'a link leads out'],
    ['Read', 'file_path', path.join('broken', 'key.txt'), 'a link leads nowhere'],
    ['Read', 'file_path', path.join('src', 'gone.ts'), 'nothing is there'],
  ])('%s of %s %s asks about access outside: %s', (name, key, at) => {
    const card = ask(name, key, at);
    expect(card.title).toBe('Access outside this workspace?');
    expect(card.impact).toBe('This can reveal files that are not part of repo.');
  });

  describe('when a file search names its place in the pattern', () => {
    const search = (input: Record<string, unknown>) => ({ callId: asToolCallId('c10'), name: 'Glob', input });
    const cardOf = (input: Record<string, unknown>) => describePermissionRequest(search(input), agents, repo);

    it('names the folder outside, whether the pattern or the path leads there', () => {
      const outside = path.join(folder, 'private');
      for (const input of [
        { pattern: path.join(outside, '*.txt') },
        { pattern: path.join(outside, 'key.txt') },
        { pattern: path.join(outside, '*.txt'), path: repo },
        { pattern: path.join(repo, 'src', '*'), path: outside },
      ]) {
        const card = cardOf(input);
        expect(card.title).toBe('Access outside this workspace?');
        expect(card.target).toBe(outside);
      }
    });

    it('follows a link in the pattern', () => {
      const card = cardOf({ pattern: path.join(repo, 'shared', '*') });
      expect(card.title).toBe('Access outside this workspace?');
      expect(card.target).toBe('shared');
    });

    it.each([
      ['a full path in the workspace', () => ({ pattern: path.join(repo, 'src', '**', '*.ts') }), 'src'],
      ['a pattern of the searched folder', () => ({ pattern: '**/*.ts', path: path.join(repo, 'src') }), 'src'],
    ])('stays in the workspace with %s', (_what, input, target) => {
      const card = cardOf(input());
      expect(card.title).toBe('List files here?');
      expect(card.target).toBe(target);
    });

    it('lets an answer for this run cover that search only', () => {
      const inside = search({ pattern: '**/*.ts' });
      const grants = createSessionGrants();
      grants.remember(inside, { mode: 'allow_session', sessionScope: cardOf(inside.input).sessionScope }, agents);
      expect(grants.covers(inside)).toBe(true);
      expect(grants.covers(search({ pattern: path.join(folder, 'private', '*') }))).toBe(false);
      expect(cardOf(inside.input).sessionLabel).toBe('allow this search for this run');
    });
  });

  describe('when it changes files', () => {
    const change = (name: string, input: Record<string, unknown>) =>
      describePermissionRequest({ callId: asToolCallId('c11'), name, input }, agents, repo);
    const INSIDE = 'This changes content on disk. You can review the result in git.';

    it.each([
      ['an existing file', path.join('src', 'app.ts')],
      ['a new file in a new folder', path.join('src', 'new', 'app.ts')],
      ['a new file behind a link that stays', path.join('code', 'new.ts')],
    ])('asks about %s of the workspace', (_what, at) => {
      for (const [name, key] of [['Write', 'file_path'], ['Edit', 'file_path'], ['NotebookEdit', 'notebook_path']] as const) {
        const card = change(name, { [key]: path.join(repo, at) });
        expect(card.title).toBe('Change this file?');
        expect(card.target).toBe(at);
        expect(card.impact).toBe(INSIDE);
        expect(card.sessionScope.inputKeys).toEqual([key]);
      }
    });

    it.each([
      ['a file elsewhere', path.join('..', 'private', 'key.txt')],
      ['a file a link leads to', path.join('shared', 'key.txt')],
      ['a new file in a new folder behind a link', path.join('shared', 'new', 'key.txt')],
      ['a new file where a link leads nowhere', 'broken'],
    ])('says that %s lies outside', (_what, at) => {
      for (const [name, key] of [['Write', 'file_path'], ['Edit', 'file_path'], ['NotebookEdit', 'notebook_path']] as const) {
        const card = change(name, { [key]: at });
        expect(card.title).toBe('Change a file outside this workspace?');
        expect(card.target).toBe(at);
        expect(card.impact).toBe('This changes a file that is not part of repo.');
      }
    });

    const patch = (...files: string[]) => ['*** Begin Patch', ...files.flatMap((file) => [`*** Add File: ${file}`, '+x']), '*** End Patch'].join('\n');

    it.each([
      ['a list of changes', { changes: [{ path: 'src/app.ts', kind: 'update' }, { path: 'src/b.ts', kind: 'add' }] }],
      ['the text of a patch', { patchText: patch('src/app.ts', 'src/b.ts') }],
    ])('names the files of %s', (_what, input) => {
      const card = change('apply_patch', input);
      expect(card.title).toBe('Change these files?');
      expect(card.targetLabel).toBe('Files');
      expect(card.target).toBe('src/app.ts, src/b.ts');
      expect(card.impact).toBe(INSIDE);
      expect(card.sessionScope.inputKeys).toEqual(Object.keys(input));
    });

    it.each([
      ['one file of several', () => ({ patchText: patch('src/app.ts', '../private/new.txt') }), '../private/new.txt and 1 more'],
      ['the only file, behind a link', () => ({ patchText: patch('shared/new.txt') }), 'shared/new.txt'],
      ['a listed file', () => ({ changes: [{ path: 'src/app.ts', kind: 'update' }, { path: '../private/key.txt', kind: 'delete' }] }), '../private/key.txt and 1 more'],
      ['the file an agent asks about on its own', () => ({ filepath: path.join(folder, 'private', 'key.txt'), parentDir: path.join(folder, 'private') }), undefined],
      ['the new place of a file that moves', () => ({ patchText: '*** Begin Patch\n*** Update File: src/app.ts\n*** Move to: ../private/app.ts\n*** End Patch' }), '../private/app.ts and 1 more'],
      ['the new place of a listed file', () => ({ changes: [{ path: 'src/app.ts', kind: 'update', move_path: '../private/app.ts' }] }), '../private/app.ts and 1 more'],
    ])('says when a patch reaches outside: %s', (_what, input, target) => {
      const card = change('apply_patch', input());
      expect(card.title).toBe('Change a file outside this workspace?');
      expect(card.target).toBe(target ?? path.join(folder, 'private', 'key.txt'));
      expect(card.impact).toBe('This changes a file that is not part of repo.');
    });

    it('counts the rest when many files lie outside', () => {
      const card = change('apply_patch', { changes: Array.from({ length: 8 }, (_, i) => ({ path: `../private/${i}.txt`, kind: 'add' })) });
      expect(card.title).toBe('Change files outside this workspace?');
      expect(card.target).toBe('../private/0.txt, ../private/1.txt, ../private/2.txt, ../private/3.txt, ../private/4.txt and 3 more');
      expect(card.impact).toBe('This changes files that are not part of repo.');
    });

    it('asks about the action itself when a patch names no file', () => {
      expect(change('apply_patch', { changes: [] }).title).toBe('Allow this action?');
    });
  });
});
