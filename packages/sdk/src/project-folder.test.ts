import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { isInsideFolder, leadsInto, projectFolder, repositoryRoot, staysInFolder } from './project-folder.js';

let tmp: string;
beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'mox-project-'));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await removeDir(tmp);
});

const folder = async (...parts: string[]) => {
  const dir = path.join(tmp, ...parts);
  await fs.mkdir(dir, { recursive: true });
  return dir;
};
const homeAt = (dir: string) => {
  vi.stubEnv('HOME', dir);
  vi.stubEnv('USERPROFILE', dir);
};

describe('projectFolder', () => {
  it('is the repository the folder is in, also from deep inside it', async () => {
    await folder('repo', '.git');
    const deep = await folder('repo', 'packages', 'a');

    expect(await projectFolder(deep)).toBe(path.join(tmp, 'repo'));
    expect(await repositoryRoot(deep)).toBe(path.join(tmp, 'repo'));
  });

  it('is the folder itself outside a repository', async () => {
    const plain = await folder('plain');

    expect(await projectFolder(plain)).toBe(plain);
    expect(await repositoryRoot(plain)).toBeUndefined();
  });

  it('is never the home folder: a project in a home kept in git ends at its own folder', async () => {
    homeAt(await folder('home'));
    await folder('home', '.git');
    const project = await folder('home', 'downloads', 'game');

    expect(await projectFolder(project)).toBe(project);
    expect(await projectFolder(path.join(tmp, 'home'))).toBeUndefined();
    expect(await projectFolder(tmp)).toBeUndefined();
  });

  it('is never the home folder opened through a link, nor one above it', async () => {
    const home = await folder('disk', 'home');
    const link = path.join(tmp, 'link');
    await fs.symlink(path.join(tmp, 'disk'), link, 'junction');
    const project = await folder('disk', 'home', 'game');

    homeAt(home);
    expect(await projectFolder(path.join(link, 'home'))).toBeUndefined();
    expect(await projectFolder(link)).toBeUndefined();

    homeAt(path.join(link, 'home'));
    expect(await projectFolder(home)).toBeUndefined();
    expect(await projectFolder(project)).toBe(project);
  });
});

describe('isInsideFolder', () => {
  it('takes the folder itself and what is under it, not a neighbour with a longer name', () => {
    const root = path.resolve('/work/game');
    expect(isInsideFolder(root, root)).toBe(true);
    expect(isInsideFolder(root, path.join(root, 'a', 'b'))).toBe(true);
    expect(isInsideFolder(root, path.join(root, '..notes'))).toBe(true);
    expect(isInsideFolder(root, path.resolve('/work/game-2'))).toBe(false);
    expect(isInsideFolder(root, path.resolve('/work'))).toBe(false);
  });
});

describe('leadsInto', () => {
  it('follows links to where a path really is', async () => {
    const project = await folder('project');
    await folder('project', 'skills');
    await folder('private');
    await fs.symlink(path.join(project, 'skills'), path.join(project, 'in'), 'junction');
    await fs.symlink(path.join(tmp, 'private'), path.join(project, 'out'), 'junction');

    expect(await leadsInto(project, path.join(project, 'in'))).toBe(true);
    expect(await leadsInto(project, path.join(project, 'out'))).toBe(false);
    expect(await leadsInto(project, path.join(project, 'missing'))).toBe(false);
  });
});

describe('staysInFolder', () => {
  it('goes by the nearest folder that is there, for one that is still to be made', async () => {
    const project = await folder('project');
    await folder('project', 'skills');
    await folder('private');
    await fs.symlink(path.join(project, 'skills'), path.join(project, 'in'), 'junction');
    await fs.symlink(path.join(tmp, 'private'), path.join(project, 'out'), 'junction');
    await fs.symlink(path.join(tmp, 'gone'), path.join(project, 'broken'), 'junction');
    const stays = (...parts: string[]) => staysInFolder(project, path.join(project, ...parts));

    expect([await stays(), await stays('skills'), await stays('new', 'er'), await stays('in', 'new')]).toEqual([true, true, true, true]);
    expect([await stays('out'), await stays('out', 'new', 'er'), await stays('broken'), await stays('broken', 'new')]).toEqual([false, false, false, false]);
    expect(await stays('..', 'private')).toBe(false);
  });
});
