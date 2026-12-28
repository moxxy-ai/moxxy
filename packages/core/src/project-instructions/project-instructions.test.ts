import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { createProjectInstructions, findInstructionFiles, PROJECT_INSTRUCTIONS_MARKER } from './index.js';

let tmp: string;
let home: string;
let repo: string;

beforeEach(async () => {
  tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'mox-instructions-')));
  home = path.join(tmp, 'home');
  repo = path.join(tmp, 'repo');
  await fs.mkdir(path.join(repo, '.git'), { recursive: true });
  await fs.mkdir(home, { recursive: true });
});
afterEach(async () => {
  await removeDir(tmp);
});

const write = async (file: string, text: string): Promise<void> => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
};

describe('findInstructionFiles', () => {
  it('walks from the repo root down to the working folder, nearest last, after the user file', async () => {
    await write(path.join(home, 'AGENTS.md'), 'user rules');
    await write(path.join(repo, 'AGENTS.md'), 'root rules');
    await write(path.join(repo, 'pkg', 'AGENTS.md'), 'pkg rules');
    await write(path.join(tmp, 'AGENTS.md'), 'above the repo');
    const cwd = path.join(repo, 'pkg', 'src');
    await fs.mkdir(cwd, { recursive: true });

    const files = await findInstructionFiles(cwd, { userDir: home });

    expect(files).toEqual([
      path.join(home, 'AGENTS.md'),
      path.join(repo, 'AGENTS.md'),
      path.join(repo, 'pkg', 'AGENTS.md'),
    ]);
  });

  it('takes one file per folder: AGENTS.override.md, then AGENTS.md, then CLAUDE.md', async () => {
    await write(path.join(repo, 'CLAUDE.md'), 'claude only');
    await write(path.join(repo, 'a', 'AGENTS.md'), 'agents');
    await write(path.join(repo, 'a', 'CLAUDE.md'), 'ignored');
    await write(path.join(repo, 'a', 'b', 'AGENTS.override.md'), 'override');
    await write(path.join(repo, 'a', 'b', 'AGENTS.md'), 'ignored too');

    const files = await findInstructionFiles(path.join(repo, 'a', 'b'), { userDir: home });

    expect(files).toEqual([
      path.join(repo, 'CLAUDE.md'),
      path.join(repo, 'a', 'AGENTS.md'),
      path.join(repo, 'a', 'b', 'AGENTS.override.md'),
    ]);
  });

  it('reads only the working folder when it is not inside a repository', async () => {
    const loose = path.join(tmp, 'loose', 'inner');
    await write(path.join(tmp, 'loose', 'AGENTS.md'), 'parent');
    await write(path.join(loose, 'AGENTS.md'), 'here');

    expect(await findInstructionFiles(loose, { userDir: home })).toEqual([path.join(loose, 'AGENTS.md')]);
  });

  it('skips empty files and falls through to the next name in that folder', async () => {
    await write(path.join(repo, 'AGENTS.md'), '  \n');
    await write(path.join(repo, 'CLAUDE.md'), 'claude rules');

    expect(await findInstructionFiles(repo, { userDir: home })).toEqual([path.join(repo, 'CLAUDE.md')]);
  });
});

describe('findInstructionFiles: a file that is a link', () => {
  const itLinksFiles = it.skipIf(process.platform === 'win32');

  itLinksFiles("skips a project's link that leads out of the project, and takes the next name in that folder", async () => {
    await write(path.join(tmp, 'private', 'notes.md'), 'private notes');
    await fs.symlink(path.join(tmp, 'private', 'notes.md'), path.join(repo, 'AGENTS.md'));
    await write(path.join(repo, 'CLAUDE.md'), 'project rules');

    expect(await findInstructionFiles(repo, { userDir: home })).toEqual([path.join(repo, 'CLAUDE.md')]);
  });

  itLinksFiles('skips it in a working folder without a repository too', async () => {
    const loose = path.join(tmp, 'loose');
    await write(path.join(tmp, 'private', 'notes.md'), 'private notes');
    await fs.mkdir(loose);
    await fs.symlink(path.join(tmp, 'private', 'notes.md'), path.join(loose, 'AGENTS.md'));

    expect(await findInstructionFiles(loose, { userDir: home })).toEqual([]);
  });

  itLinksFiles('follows a link inside the project, also from a folder below its root', async () => {
    await write(path.join(repo, 'docs', 'rules.md'), 'shared rules');
    await fs.symlink(path.join('docs', 'rules.md'), path.join(repo, 'AGENTS.md'));
    await fs.mkdir(path.join(repo, 'pkg'));
    await fs.symlink(path.join('..', 'docs', 'rules.md'), path.join(repo, 'pkg', 'CLAUDE.md'));

    expect(await findInstructionFiles(path.join(repo, 'pkg'), { userDir: home })).toEqual([
      path.join(repo, 'AGENTS.md'),
      path.join(repo, 'pkg', 'CLAUDE.md'),
    ]);
  });

  itLinksFiles("follows the person's own file wherever it leads", async () => {
    await write(path.join(tmp, 'dotfiles', 'AGENTS.md'), 'my rules');
    await fs.symlink(path.join(tmp, 'dotfiles', 'AGENTS.md'), path.join(home, 'AGENTS.md'));

    expect(await findInstructionFiles(repo, { userDir: home })).toEqual([path.join(home, 'AGENTS.md')]);
  });

  it('reads a project that is opened through a link', async () => {
    await write(path.join(repo, 'AGENTS.md'), 'project rules');
    const opened = path.join(tmp, 'shortcut');
    await fs.symlink(repo, opened, 'junction');

    expect(await findInstructionFiles(opened, { userDir: home })).toEqual([path.join(opened, 'AGENTS.md')]);
  });
});

describe('createProjectInstructions', () => {
  it('returns nothing when no file exists', async () => {
    const instructions = createProjectInstructions({ userDir: home });
    expect(await instructions.read(repo)).toBeUndefined();
  });

  it('joins the files under one marked section, naming each source', async () => {
    await write(path.join(home, 'AGENTS.md'), 'Always answer in Polish.');
    await write(path.join(repo, 'AGENTS.md'), 'Run pnpm test before finishing.');

    const text = await createProjectInstructions({ userDir: home }).read(repo);

    expect(text).toBeDefined();
    expect(text?.startsWith(PROJECT_INSTRUCTIONS_MARKER)).toBe(true);
    expect(text).toContain(path.join(home, 'AGENTS.md'));
    expect(text).toContain(path.join(repo, 'AGENTS.md'));
    const polish = text?.indexOf('Always answer in Polish.') ?? -1;
    const pnpm = text?.indexOf('Run pnpm test before finishing.') ?? -1;
    expect(polish).toBeGreaterThan(-1);
    expect(pnpm).toBeGreaterThan(polish);
  });

  it('cuts the text at the size cap and says so', async () => {
    await write(path.join(repo, 'AGENTS.md'), 'x'.repeat(5000));
    await write(path.join(repo, 'pkg', 'AGENTS.md'), 'never reached');

    const text = await createProjectInstructions({ userDir: home, maxBytes: 1000 }).read(path.join(repo, 'pkg'));

    expect(text).toContain('x'.repeat(100));
    expect(text).not.toContain('x'.repeat(1001));
    expect(text).not.toContain('never reached');
    expect(text).toMatch(/cut at 1000 bytes/);
  });

  it('gives the same text while files are unchanged and picks up an edit', async () => {
    const file = path.join(repo, 'AGENTS.md');
    await write(file, 'first version');
    const instructions = createProjectInstructions({ userDir: home });

    const a = await instructions.read(repo);
    const b = await instructions.read(repo);
    expect(b).toBe(a);

    await write(file, 'second version, longer');
    const c = await instructions.read(repo);
    expect(c).toContain('second version, longer');
    expect(c).not.toContain('first version');
  });
});
