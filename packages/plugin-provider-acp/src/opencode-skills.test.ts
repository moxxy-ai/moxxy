import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { readOpenCodeSkillNames } from './opencode-skills.js';

let root: string;
let home: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'opencode-skills-'));
  home = path.join(root, 'home');
  vi.stubEnv('XDG_CONFIG_HOME', '');
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await removeDir(root);
});

async function file(...parts: string[]): Promise<void> {
  const target = path.join(root, ...parts);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, '---\ndescription: A skill\n---\nSteps.\n');
}
const names = async (cwd = home) => [...(await readOpenCodeSkillNames({ home })({ cwd }))].sort();

/** The rules are OpenCode's own: opencode.ai/docs/skills, "Discovery" and "IDs". */
describe('the names of the skills OpenCode reads itself', () => {
  it("come from the person's shared folders and OpenCode's own", async () => {
    await file('home', '.claude', 'skills', 'animate', 'SKILL.md');
    await file('home', '.agents', 'skills', 'tdd', 'SKILL.md');
    await file('home', '.config', 'opencode', 'skills', 'media', 'SKILL.md');

    expect(await names()).toEqual(['animate', 'media', 'tdd']);
  });

  it("follow the person's own place for settings", async () => {
    vi.stubEnv('XDG_CONFIG_HOME', path.join(root, 'settings'));
    await file('settings', 'opencode', 'skills', 'media', 'SKILL.md');
    await file('home', '.config', 'opencode', 'skills', 'unread', 'SKILL.md');

    expect(await names()).toEqual(['media']);
  });

  it('come from the project and every folder above it', async () => {
    await file('repo', 'packages', 'app', '.claude', 'skills', 'app-notes', 'SKILL.md');
    await file('repo', '.agents', 'skills', 'release', 'SKILL.md');
    await file('repo', '.opencode', 'skills', 'review-api', 'SKILL.md');

    expect(await names(path.join(root, 'repo', 'packages', 'app'))).toEqual(['app-notes', 'release', 'review-api']);
  });

  it('are the folder of the SKILL.md, however it is grouped, or a Markdown file at the top', async () => {
    await file('home', '.claude', 'skills', 'synced', 'account', 'docs', 'SKILL.md');
    await file('home', '.claude', 'skills', 'glossary.md');
    await file('home', '.claude', 'skills', 'synced', 'README.md');

    expect(await names()).toEqual(['docs', 'glossary']);
  });

  it('leave out what OpenCode skips: hidden folders, node_modules and anything inside a skill', async () => {
    await file('home', '.claude', 'skills', '.trash', 'old', 'SKILL.md');
    await file('home', '.claude', 'skills', 'node_modules', 'pkg', 'SKILL.md');
    await file('home', '.claude', 'skills', 'design', 'SKILL.md');
    await file('home', '.claude', 'skills', 'design', 'examples', 'sample', 'SKILL.md');

    expect(await names()).toEqual(['design']);
  });

  it('include a linked skill folder, and a link that leads back up does no harm', async () => {
    await file('shared', 'grilling', 'SKILL.md');
    await mkdir(path.join(home, '.claude', 'skills'), { recursive: true });
    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    await symlink(path.join(root, 'shared', 'grilling'), path.join(home, '.claude', 'skills', 'grilling'), linkType);
    await symlink(path.join(home, '.claude'), path.join(home, '.claude', 'skills', 'up'), linkType);

    expect(await names()).toContain('grilling');
  });

  it('are none when there are no such folders', async () => {
    expect(await names(path.join(root, 'nowhere'))).toEqual([]);
  });
});
