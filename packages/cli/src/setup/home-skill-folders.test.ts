import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setupSession } from '../setup.js';
import { removeDirSync } from '@moxxy/vitest-preset/fs';

function writeSkill(dir: string, name: string): void {
  mkdirSync(path.join(dir, name), { recursive: true });
  writeFileSync(path.join(dir, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${name} test skill\n---\nBody.\n`);
}

describe('setupSession and the home Claude Code / Codex skill folders', () => {
  const saved = { home: process.env.HOME, userProfile: process.env.USERPROFILE, moxxyHome: process.env.MOXXY_HOME };
  let root: string;
  let cwd: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(os.tmpdir(), 'moxxy-home-skills-'));
    // os.homedir() reads HOME on macOS and Linux, USERPROFILE on Windows.
    process.env.HOME = process.env.USERPROFILE = root;
    process.env.MOXXY_HOME = path.join(root, '.moxxy');
    writeSkill(path.join(root, '.claude', 'skills'), 'home-claude');
    writeSkill(path.join(root, '.agents', 'skills'), 'home-agents');
    cwd = path.join(root, 'project');
    writeSkill(path.join(cwd, '.agents', 'skills'), 'project-agents');
  });

  afterEach(() => {
    for (const [key, value] of [['HOME', saved.home], ['USERPROFILE', saved.userProfile], ['MOXXY_HOME', saved.moxxyHome]] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    removeDirSync(root);
  });

  async function skillNames(config?: string): Promise<string[]> {
    const configPath = path.join(root, 'config.yaml');
    if (config) writeFileSync(configPath, config);
    const session = await setupSession({
      cwd,
      ...(config ? { configPath } : { skipUserConfig: true }),
      disableKeytar: true,
      skipKeyPrompt: true,
      tolerateNoProvider: true,
    });
    try {
      return session.skills.list().map((skill) => skill.frontmatter.name);
    } finally {
      await session.close();
    }
  }

  it('reads the project folders but leaves the home folders out unless the config turns them on', async () => {
    const names = await skillNames();
    expect(names).toContain('project-agents');
    expect(names).not.toContain('home-claude');
    expect(names).not.toContain('home-agents');
  }, 60_000);

  it('reads the home folders when skills.includeHomeFolders is on', async () => {
    const names = await skillNames('skills:\n  includeHomeFolders: true\n');
    expect(names).toEqual(expect.arrayContaining(['project-agents', 'home-claude', 'home-agents']));
  }, 60_000);
});
