/**
 * Skill CRUD test — drives the file ops against a tempdir HOME and
 * asserts the validator rejects unsafe names.
 *
 * We override `process.env.HOME` so `os.homedir()` returns the tempdir
 * (works on macOS + Linux). Mocking the ESM-imported `homedir` named
 * binding doesn't survive `vi.resetModules` reliably; the env-var
 * route is the documented, in-process API for `homedir()` and is
 * exactly what we want under test.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deleteSkill, listSkills, readSkill, writeSkill } from './skills';
import { removeDirSync } from '@moxxy/vitest-preset/fs';

let tmpHome: string;
let savedHome: string | undefined;
let savedMoxxyHome: string | undefined;

beforeEach(() => {
  tmpHome = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'moxxy-skills-')));
  savedHome = process.env.HOME;
  savedMoxxyHome = process.env.MOXXY_HOME;
  process.env.HOME = process.env.USERPROFILE = tmpHome;
  // skillsDir() = moxxyHome()/skills; with no $MOXXY_HOME it falls to
  // <HOME>/.moxxy/skills. Clear any leaked override so the HOME route applies.
  delete process.env.MOXXY_HOME;
});

afterEach(() => {
  process.env.HOME = process.env.USERPROFILE = savedHome;
  if (savedMoxxyHome === undefined) delete process.env.MOXXY_HOME;
  else process.env.MOXXY_HOME = savedMoxxyHome;
  removeDirSync(tmpHome);
});

describe('skills', () => {
  it('lists nothing in a fresh home', async () => {
    expect(await listSkills()).toEqual([]);
  });

  it('round-trips a skill', async () => {
    await writeSkill('hello.md', '# hi');
    const list = await listSkills();
    expect(list.map((s) => s.name)).toEqual(['hello.md']);
    expect(await readSkill('hello.md')).toBe('# hi');
  });

  it('writes skills under $MOXXY_HOME when relocated (matches the runner loader)', async () => {
    // The runner's skill loader reads moxxyHome()/skills; if the desktop wrote to
    // a hardcoded ~/.moxxy/skills the agent would never see a skill the user
    // authored after relocating state with $MOXXY_HOME.
    const relocated = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'moxxy-home-')));
    try {
      process.env.MOXXY_HOME = relocated;
      await writeSkill('relocated.md', '# moved');
      expect((await listSkills()).map((s) => s.name)).toEqual(['relocated.md']);
      expect(await readSkill('relocated.md')).toBe('# moved');
    } finally {
      removeDirSync(relocated);
    }
  });

  it('rejects path traversal', async () => {
    await expect(writeSkill('../evil.md', 'x')).rejects.toThrow(/invalid/);
    await expect(readSkill('a/b.md')).rejects.toThrow(/invalid/);
    await expect(writeSkill('plain.txt', 'x')).rejects.toThrow(/invalid/);
  });

  it('rejects a Windows backslash separator (subdir slip)', async () => {
    // `sub\evil.md` has no `/`, no `..`, and ends `.md`, so it used to pass —
    // but `\` is a path separator on Windows, so it would escape into a subdir.
    await expect(writeSkill('sub\\evil.md', 'x')).rejects.toThrow(/invalid/);
    await expect(readSkill('sub\\evil.md')).rejects.toThrow(/invalid/);
    // A plain, separator-free `.md` name still round-trips.
    await writeSkill('ok.md', 'fine');
    expect(await readSkill('ok.md')).toBe('fine');
  });

  it('only lists .md files, sorted', async () => {
    await writeSkill('zebra.md', 'z');
    await writeSkill('apple.md', 'a');
    const list = await listSkills();
    expect(list.map((s) => s.name)).toEqual(['apple.md', 'zebra.md']);
  });

  it('excludes AppleDouble files from global and workspace cards while showing real errors', async () => {
    await writeSkill('design.md', '---\nname: design\ndescription: Design a page.\n---\n');
    const metadata = Buffer.from('0005160700020000', 'hex');
    writeFileSync(path.join(tmpHome, '.moxxy', 'skills', '._design.md'), metadata);
    const workspaceCwd = path.join(tmpHome, 'project');
    const dir = path.join(workspaceCwd, '.moxxy', 'skills');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'broken.md'), 'Missing frontmatter');
    writeFileSync(path.join(dir, '._broken.md'), metadata);

    expect(await listSkills({ workspaceCwd })).toMatchObject([
      { name: 'broken.md', scope: 'workspace', problem: expect.stringMatching(/name/) },
      { name: 'design.md', description: 'Design a page.' },
    ]);
  });

  it('deletes a skill, and deleting a missing one is a no-op', async () => {
    await writeSkill('gone.md', 'bye');
    await deleteSkill('gone.md');
    expect((await listSkills()).map((s) => s.name)).toEqual([]);
    // ENOENT on a second delete is swallowed (idempotent).
    await expect(deleteSkill('gone.md')).resolves.toBeUndefined();
  });

  it('writeSkill overwrites atomically without truncating on overwrite', async () => {
    await writeSkill('note.md', 'first version');
    await writeSkill('note.md', 'second version');
    expect(await readSkill('note.md')).toBe('second version');
    // The atomic rename never leaves a stray *.tmp sibling behind.
    const list = await listSkills();
    expect(list.map((s) => s.name)).toEqual(['note.md']);
  });

  describe('folder skills (<name>/SKILL.md, as `npx skills` installs them)', () => {
    const skillsRoot = (): string => path.join(tmpHome, '.moxxy', 'skills');
    const writeFolderSkill = (folder: string, frontmatter: string, extra: Record<string, string> = {}): void => {
      const dir = path.join(skillsRoot(), folder);
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, 'SKILL.md'), `---\n${frontmatter}\n---\nbody`);
      for (const [file, body] of Object.entries(extra)) writeFileSync(path.join(dir, file), body);
    };

    it('lists a folder skill next to flat ones, ignoring its reference files', async () => {
      await writeSkill('flat.md', '---\nname: flat\ndescription: Flat one.\n---\n');
      writeFolderSkill('animate', 'name: animate\ndescription: Build an animation.', { 'RECIPES.md': '# recipes' });
      const list = await listSkills();
      expect(list.map((s) => s.name)).toEqual(['animate/SKILL.md', 'flat.md']);
      expect(list[0]).toMatchObject({ editable: true, description: 'Build an animation.' });
      expect(list[0]?.problem).toBeUndefined();
    });

    it.skipIf(process.platform === 'win32')('lists a skill file that is a link, as the agent loads it', async () => {
      const elsewhere = path.join(tmpHome, 'elsewhere.md');
      writeFileSync(elsewhere, '---\nname: elsewhere\ndescription: d\n---\nbody');
      mkdirSync(skillsRoot(), { recursive: true });
      symlinkSync(elsewhere, path.join(skillsRoot(), 'elsewhere.md'));

      expect((await listSkills()).map((skill) => skill.name)).toContain('elsewhere.md');
    });

    it('marks a skill the agent cannot load and says why', async () => {
      writeFolderSkill('broken', 'description: No name here.');
      await writeSkill('Bad Name.md', '---\nname: Bad Name\ndescription: x\n---\n');
      const list = await listSkills();
      expect(list.find((s) => s.name === 'broken/SKILL.md')?.problem).toMatch(/name/);
      expect(list.find((s) => s.name === 'Bad Name.md')?.problem).toMatch(/name/);
    });

    it('reads, writes and deletes a folder skill (the whole folder)', async () => {
      writeFolderSkill('animate', 'name: animate\ndescription: x', { 'RECIPES.md': '# recipes' });
      await writeSkill('animate/SKILL.md', 'edited');
      expect(await readSkill('animate/SKILL.md')).toBe('edited');
      await deleteSkill('animate/SKILL.md');
      expect(existsSync(path.join(skillsRoot(), 'animate'))).toBe(false);
      expect(await listSkills()).toEqual([]);
    });

    it('accepts only <folder>/SKILL.md, never other nested paths', async () => {
      await expect(readSkill('animate/RECIPES.md')).rejects.toThrow(/invalid/);
      await expect(readSkill('a/b/SKILL.md')).rejects.toThrow(/invalid/);
      await expect(readSkill('../SKILL.md')).rejects.toThrow(/invalid/);
      await expect(deleteSkill('animate\\SKILL.md')).rejects.toThrow(/invalid/);
    });
  });

  it('lists the skills of ~/.claude/skills and ~/.agents/skills read-only, with their source, only when they are turned on', async () => {
    for (const [folder, name] of [['.claude', 'from-claude'], ['.agents', 'from-agents']] as const) {
      mkdirSync(path.join(tmpHome, folder, 'skills', name, 'references'), { recursive: true });
      writeFileSync(path.join(tmpHome, folder, 'skills', name, 'SKILL.md'), `---\nname: ${name}\ndescription: d ${name}\n---\nbody ${name}`);
      writeFileSync(path.join(tmpHome, folder, 'skills', name, 'references', 'notes.md'), 'not a skill');
    }
    await writeSkill('own.md', '---\nname: own\ndescription: mine\n---\n');

    expect(await listSkills()).toEqual([{ name: 'own.md', editable: true, description: 'mine' }]);
    const list = await listSkills({ includeHomeFolders: true });

    expect(list).toEqual([
      { name: 'own.md', editable: true, description: 'mine' },
      { name: 'from-claude/SKILL.md', editable: false, source: 'claude', description: 'd from-claude' },
      { name: 'from-agents/SKILL.md', editable: false, source: 'agents', description: 'd from-agents' },
    ]);
    expect(await readSkill('from-claude/SKILL.md', { source: 'claude' })).toContain('body from-claude');
    expect(await readSkill('from-agents/SKILL.md', { source: 'agents' })).toContain('body from-agents');
  });

  it("lists the workspace's own skill folders first, read-only and marked as the workspace's", async () => {
    const ws = path.join(tmpHome, 'project');
    const put = (rel: string, name: string) => {
      mkdirSync(path.dirname(path.join(ws, rel)), { recursive: true });
      writeFileSync(path.join(ws, rel), `---\nname: ${name}\ndescription: d ${name}\n---\nbody ${name}`);
    };
    put('.moxxy/skills/flat.md', 'flat');
    put('.moxxy/skills/folder/SKILL.md', 'folder');
    put('.claude/skills/ws-claude/SKILL.md', 'ws-claude');
    put('.agents/skills/ws-agents/SKILL.md', 'ws-agents');
    await writeSkill('own.md', '---\nname: own\ndescription: mine\n---\n');

    const list = await listSkills({ workspaceCwd: ws });

    expect(list).toEqual([
      { name: 'flat.md', editable: false, scope: 'workspace', description: 'd flat' },
      { name: 'folder/SKILL.md', editable: false, scope: 'workspace', description: 'd folder' },
      { name: 'ws-claude/SKILL.md', editable: false, scope: 'workspace', source: 'claude', description: 'd ws-claude' },
      { name: 'ws-agents/SKILL.md', editable: false, scope: 'workspace', source: 'agents', description: 'd ws-agents' },
      { name: 'own.md', editable: true, description: 'mine' },
    ]);
    expect(await readSkill('flat.md', { workspaceCwd: ws })).toContain('body flat');
    expect(await readSkill('folder/SKILL.md', { workspaceCwd: ws })).toContain('body folder');
    expect(await readSkill('ws-agents/SKILL.md', { source: 'agents', workspaceCwd: ws })).toContain('body ws-agents');
    await expect(readSkill('../own.md', { workspaceCwd: ws })).rejects.toThrow(/invalid/);
  });
  it("says why a workspace skill is not loaded when it is a link out of the workspace, and shows nothing of its text", async () => {
    const put = (dir: string, name: string) => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: d ${name}\n---\nbody`);
    };
    const ws = path.join(tmpHome, 'project');
    put(path.join(ws, '.moxxy', 'skills', 'own'), 'own');
    put(path.join(ws, 'team', 'near'), 'near');
    put(path.join(tmpHome, 'private', 'mine'), 'mine');
    symlinkSync(path.join(ws, 'team', 'near'), path.join(ws, '.moxxy', 'skills', 'near'), 'junction');
    symlinkSync(path.join(tmpHome, 'private', 'mine'), path.join(ws, '.moxxy', 'skills', 'out'), 'junction');
    mkdirSync(path.join(ws, '.agents'), { recursive: true });
    symlinkSync(path.join(tmpHome, 'private'), path.join(ws, '.agents', 'skills'), 'junction');
    await writeSkill('home.md', '---\nname: home\ndescription: d home\n---\n');
    put(path.join(tmpHome, 'dotfiles', 'linked'), 'linked');
    symlinkSync(path.join(tmpHome, 'dotfiles', 'linked'), path.join(tmpHome, '.moxxy', 'skills', 'linked'), 'junction');
    const problem = expect.stringContaining('outside the workspace');

    expect(await listSkills({ workspaceCwd: ws })).toEqual([
      { name: 'near/SKILL.md', editable: false, scope: 'workspace', description: 'd near' },
      { name: 'out/SKILL.md', editable: false, scope: 'workspace', problem },
      { name: 'own/SKILL.md', editable: false, scope: 'workspace', description: 'd own' },
      { name: 'mine/SKILL.md', editable: false, scope: 'workspace', source: 'agents', problem },
      { name: 'home.md', editable: true, description: 'd home' },
      { name: 'linked/SKILL.md', editable: true, description: 'd linked' },
    ]);
  });

  describe('a skill saved in more than one folder', () => {
    const put = (dir: string, folder: string, name: string, description = `in ${dir}`) => {
      mkdirSync(path.join(dir, folder), { recursive: true });
      writeFileSync(path.join(dir, folder, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\nbody`);
    };
    const home = (...parts: string[]): string => path.join(tmpHome, ...parts);

    it('is listed once, as the copy the agent loads (~/.moxxy over ~/.agents over ~/.claude)', async () => {
      put(home('.claude', 'skills'), 'shared', 'shared');
      put(home('.agents', 'skills'), 'shared', 'shared');
      put(home('.claude', 'skills'), 'pair', 'pair');
      put(home('.agents', 'skills'), 'pair', 'pair', 'the agents copy');
      put(home('.moxxy', 'skills'), 'shared', 'shared', 'my own copy');

      const list = await listSkills({ includeHomeFolders: true });

      expect(list).toEqual([
        { name: 'shared/SKILL.md', editable: true, description: 'my own copy' },
        { name: 'pair/SKILL.md', editable: false, source: 'agents', description: 'the agents copy' },
      ]);
    });

    it("shows the workspace's copy in place of a global one, and matches by the skill's own name", async () => {
      const ws = home('project');
      put(path.join(ws, '.agents', 'skills'), 'review-folder', 'review', 'workspace review');
      put(home('.moxxy', 'skills'), 'review', 'review');

      expect(await listSkills({ workspaceCwd: ws, includeHomeFolders: true })).toEqual([
        { name: 'review-folder/SKILL.md', editable: false, scope: 'workspace', source: 'agents', description: 'workspace review' },
      ]);
    });

    it('keeps a copy that loads when a later copy cannot', async () => {
      put(home('.claude', 'skills'), 'tool', 'tool', 'works');
      mkdirSync(home('.agents', 'skills', 'tool'), { recursive: true });
      writeFileSync(home('.agents', 'skills', 'tool', 'SKILL.md'), '---\ndescription: no name\n---\n');

      const list = await listSkills({ includeHomeFolders: true });

      expect(list).toEqual([{ name: 'tool/SKILL.md', editable: false, source: 'claude', description: 'works' }]);
    });
  });
});
