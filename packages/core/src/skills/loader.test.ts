import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { posixFileModes } from '@moxxy/vitest-preset/platform';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  defaultSharedProjectSkillsDirs,
  defaultSharedUserSkillsDirs,
  defaultUserSkillsDir,
  discoverSkills,
  startSkillDiscovery,
} from './loader.js';
import { createLogger, silentLogger } from '../logger.js';
import { removeDir } from '@moxxy/vitest-preset/fs';

let tmp: string;
/** Windows lets only an administrator link a file; a folder link is a junction there. */
const symlinkedFiles = process.platform !== 'win32';

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'mox-skills-'));
});
afterEach(async () => {
  await removeDir(tmp);
});

const writeSkill = async (dir: string, name: string, body = '...') => {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, `${name}.md`),
    `---\nname: ${name}\ndescription: skill ${name}\ntriggers: [${name}]\n---\n${body}`,
  );
};

describe('discoverSkills', () => {
  it('loads skills from project, user, plugin, and builtin', async () => {
    await writeSkill(path.join(tmp, 'project'), 'a-project');
    await writeSkill(path.join(tmp, 'user'), 'b-user');
    await writeSkill(path.join(tmp, 'plugin'), 'c-plugin');
    await writeSkill(path.join(tmp, 'builtin'), 'd-builtin');

    const skills = await discoverSkills({
      projectDir: path.join(tmp, 'project'),
      userDir: path.join(tmp, 'user'),
      pluginDirs: [path.join(tmp, 'plugin')],
      builtinDir: path.join(tmp, 'builtin'),
      logger: silentLogger,
    });
    const names = skills.map((s) => s.frontmatter.name).sort();
    expect(names).toEqual(['a-project', 'b-user', 'c-plugin', 'd-builtin']);
  });

  it('project scope overrides user/builtin with the same skill name', async () => {
    await writeSkill(path.join(tmp, 'project'), 'shared', 'project body');
    await writeSkill(path.join(tmp, 'user'), 'shared', 'user body');
    await writeSkill(path.join(tmp, 'builtin'), 'shared', 'builtin body');

    const skills = await discoverSkills({
      projectDir: path.join(tmp, 'project'),
      userDir: path.join(tmp, 'user'),
      builtinDir: path.join(tmp, 'builtin'),
      logger: silentLogger,
    });
    expect(skills).toHaveLength(1);
    expect(skills[0]!.scope).toBe('project');
    expect(skills[0]!.body).toContain('project body');
  });

  it('ignores AppleDouble files during recursive discovery without masking real warnings', async () => {
    const dir = path.join(tmp, 'nested');
    await writeSkill(dir, 'design');
    await fs.writeFile(path.join(dir, '._design.md'), Buffer.from('0005160700020000', 'hex'));
    await fs.writeFile(path.join(tmp, 'broken.md'), 'Missing frontmatter');
    const warnings: string[] = [];
    const logger = createLogger({ minLevel: 'warn', sink: (line) => warnings.push(line) });

    const skills = await discoverSkills({ userDir: tmp, logger });

    expect(skills.map((skill) => skill.frontmatter.name)).toEqual(['design']);
    expect(warnings).toEqual([expect.stringContaining('broken.md')]);
  });

  it('silently skips files with invalid frontmatter', async () => {
    const dir = path.join(tmp, 'project');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'bad.md'), '---\nname: Bad Name\n---\n');
    const skills = await discoverSkills({ projectDir: dir, userDir: path.join(tmp, 'noop'), logger: silentLogger });
    expect(skills).toHaveLength(0);
  });

  it.skipIf(!posixFileModes)('skips a single unreadable .md but still loads the rest of the tree (u46-5)', async () => {
    // A permission-denied read used to throw out of loadDir and abort discovery
    // of every remaining skill in every source. It must now degrade to skipping
    // just the bad file. (chmod 000 has no teeth as root, so skip there.)
    if (typeof process.getuid === 'function' && process.getuid() === 0) return;
    const dir = path.join(tmp, 'project');
    await writeSkill(dir, 'good-one');
    const badPath = path.join(dir, 'unreadable.md');
    await fs.writeFile(
      badPath,
      '---\nname: unreadable\ndescription: x\ntriggers: [unreadable]\n---\nbody',
    );
    await fs.chmod(badPath, 0o000);
    try {
      const skills = await discoverSkills({
        projectDir: dir,
        userDir: path.join(tmp, 'noop'),
        logger: silentLogger,
      });
      // The valid skill survives even though a sibling .md was unreadable.
      expect(skills.map((s) => s.frontmatter.name)).toEqual(['good-one']);
    } finally {
      // Restore perms so afterEach rm can clean up.
      await fs.chmod(badPath, 0o644).catch(() => {});
    }
  });

  it('returns empty list when directories do not exist', async () => {
    const skills = await discoverSkills({
      projectDir: path.join(tmp, 'no-project'),
      userDir: path.join(tmp, 'no-user'),
      logger: silentLogger,
    });
    expect(skills).toEqual([]);
  });

  it('loads a folder skill (<name>/SKILL.md) whose description is longer than 240 chars', async () => {
    const dir = path.join(tmp, 'user', 'animate');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(
      path.join(dir, 'SKILL.md'),
      `---\nname: animate\ndescription: ${'Build an animation from scratch. '.repeat(15)}\n---\nbody`,
    );
    const skills = await discoverSkills({ userDir: path.join(tmp, 'user'), logger: silentLogger });
    expect(skills.map((s) => s.frontmatter.name)).toEqual(['animate']);
  });

  it('bounds directory recursion depth (deep tree does not crash, deepest skill skipped)', async () => {
    const root = path.join(tmp, 'project');
    // A shallow skill (loaded) and a very deeply-nested one (beyond the depth cap).
    await writeSkill(root, 'shallow');
    let deep = root;
    for (let i = 0; i < 20; i++) deep = path.join(deep, `lvl${i}`);
    await writeSkill(deep, 'too-deep');

    const skills = await discoverSkills({
      projectDir: root,
      userDir: path.join(tmp, 'noop'),
      logger: silentLogger,
    });
    const names = skills.map((s) => s.frontmatter.name);
    expect(names).toContain('shallow');
    expect(names).not.toContain('too-deep');
  });
});

describe("discoverSkills: what the person's own skill folder holds", () => {
  const user = () => path.join(tmp, 'user');
  const load = async (opts: Parameters<typeof discoverSkills>[0] = {}) =>
    (await discoverSkills({ userDir: user(), logger: silentLogger, ...opts })).map((s) => s.frontmatter.name).sort();

  it('loads a skill folder and a skill file that are links, as the Skills view shows them', async () => {
    await fs.mkdir(user(), { recursive: true });
    await fs.mkdir(path.join(tmp, 'elsewhere', 'linked'), { recursive: true });
    await fs.writeFile(path.join(tmp, 'elsewhere', 'linked', 'SKILL.md'), '---\nname: linked\ndescription: d\n---\nbody');
    await fs.symlink(path.join(tmp, 'elsewhere', 'linked'), path.join(user(), 'linked'), 'junction');
    await writeSkill(path.join(tmp, 'elsewhere'), 'linked-file');
    if (symlinkedFiles) await fs.symlink(path.join(tmp, 'elsewhere', 'linked-file.md'), path.join(user(), 'linked-file.md'));

    expect(await load()).toEqual(symlinkedFiles ? ['linked', 'linked-file'] : ['linked']);
  });

  it('goes round no circle of links, and a link to nothing takes no other skill with it', async () => {
    await writeSkill(user(), 'present');
    await fs.symlink(user(), path.join(user(), 'round'), 'junction');
    await fs.symlink(path.join(tmp, 'gone'), path.join(user(), 'broken'), 'junction');
    const read = vi.spyOn(fs, 'readFile');
    try {
      expect(await load()).toEqual(['present']);
      expect(read.mock.calls.filter(([file]) => String(file).endsWith('present.md'))).toHaveLength(1);
    } finally {
      read.mockRestore();
    }
  });

  describe('a link to a whole disk', () => {
    const disk = path.parse(os.tmpdir()).root;

    /** The folders read, by where they really are. The disk reads as empty here, so no test walks it. */
    const watchFolders = () => {
      const readdir = fs.readdir.bind(fs);
      const folders: string[] = [];
      const spy = vi.spyOn(fs, 'readdir').mockImplementation((async (...args: Parameters<typeof fs.readdir>) => {
        const real = await fs.realpath(args[0] as string).catch(() => String(args[0]));
        folders.push(real);
        return real === disk ? [] : readdir(...args);
      }) as typeof fs.readdir);
      return { folders, stop: () => spy.mockRestore() };
    };

    it('is not searched when it sits among the skills, and the skills beside it load', async () => {
      const project = path.join(tmp, 'repo', '.moxxy', 'skills');
      await writeSkill(project, 'present');
      await fs.symlink(disk, path.join(project, 'disk'), 'junction');
      const { folders, stop } = watchFolders();
      try {
        expect(await load({ projectDir: project })).toEqual(['present']);
        expect(folders).not.toContain(disk);
      } finally {
        stop();
      }
    });

    it('is not searched when it stands in for the skills folder itself', async () => {
      const project = path.join(tmp, 'repo', '.moxxy', 'skills');
      await fs.mkdir(path.dirname(project), { recursive: true });
      await fs.symlink(disk, project, 'junction');
      await writeSkill(user(), 'mine');
      const { folders, stop } = watchFolders();
      try {
        expect(await load({ projectDir: project })).toEqual(['mine']);
        expect(folders).not.toContain(disk);
      } finally {
        stop();
      }
    });
  });

  it('reads a skills folder that is itself a link to one kept elsewhere', async () => {
    await writeSkill(path.join(tmp, 'dotfiles', 'skills'), 'kept');
    await fs.symlink(path.join(tmp, 'dotfiles', 'skills'), user(), 'junction');

    expect(await load()).toEqual(['kept']);
  });

  it('reads a repo of skills whose skills folder is a link to the repo', async () => {
    const repo = path.join(tmp, 'repo');
    await writeSkill(path.join(repo, 'shipping'), 'ship');
    await fs.mkdir(path.join(repo, '.moxxy'));
    await fs.symlink(repo, path.join(repo, '.moxxy', 'skills'), 'junction');

    expect(await load({ projectDir: path.join(repo, '.moxxy', 'skills') })).toEqual(['ship']);
  });

  it('loads a skill whose version is a number, or whose lists are written as text', async () => {
    await fs.mkdir(user(), { recursive: true });
    await fs.writeFile(path.join(user(), 'a.md'), '---\nname: numbered\ndescription: d\nversion: 1.0\n---\nbody');
    await fs.writeFile(path.join(user(), 'b.md'), '---\nname: texts\ndescription: d\ntriggers: ship it, deploy now\ntags: ops, web\n---\nbody');

    const skills = await discoverSkills({ userDir: user(), logger: silentLogger });

    expect(skills.map((s) => s.frontmatter.name).sort()).toEqual(['numbered', 'texts']);
    expect(skills.find((s) => s.frontmatter.name === 'texts')?.frontmatter).toMatchObject({ triggers: ['ship it', 'deploy now'], tags: ['ops', 'web'] });
  });

  it("counts the folders added in the config as the person's own, below ~/.moxxy/skills", async () => {
    await writeSkill(path.join(tmp, 'extra'), 'team');
    await writeSkill(path.join(tmp, 'extra'), 'both', 'extra');
    await writeSkill(user(), 'both', 'home');

    const skills = await discoverSkills({ userDir: user(), extraDirs: [path.join(tmp, 'extra')], logger: silentLogger });

    expect(skills.map((s) => [s.frontmatter.name, s.scope, s.body]).sort()).toEqual([['both', 'user', 'home'], ['team', 'user', '...']]);
  });

  it('takes `~` in an added folder as the home folder', async () => {
    vi.stubEnv('HOME', tmp);
    vi.stubEnv('USERPROFILE', tmp);
    try {
      await writeSkill(path.join(tmp, 'team-skills'), 'team');

      const skills = await discoverSkills({ userDir: user(), extraDirs: ['~/team-skills'], logger: silentLogger });

      expect(skills.map((s) => s.frontmatter.name)).toEqual(['team']);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('says which plugin a skill came with', async () => {
    await writeSkill(path.join(tmp, 'plugin'), 'stock');

    const [stock] = await discoverSkills({ userDir: user(), pluginDirs: [{ dir: path.join(tmp, 'plugin'), plugin: '@acme/stock' }], logger: silentLogger });

    expect(stock).toMatchObject({ scope: 'plugin', plugin: '@acme/stock' });
  });
});

describe('defaultUserSkillsDir', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('lives in MOXXY_HOME when it is set', () => {
    vi.stubEnv('MOXXY_HOME', path.join(os.tmpdir(), 'moxxy-home-elsewhere'));
    expect(defaultUserSkillsDir()).toBe(path.join(os.tmpdir(), 'moxxy-home-elsewhere', 'skills'));
  });

  it('falls back to ~/.moxxy', () => {
    expect(defaultUserSkillsDir()).toBe(path.join(os.homedir(), '.moxxy', 'skills'));
  });
});

const writeFolderSkill = async (dir: string, name: string, extra = '', body = '...') => {
  await fs.mkdir(path.join(dir, name), { recursive: true });
  await fs.writeFile(
    path.join(dir, name, 'SKILL.md'),
    `---\nname: ${name}\ndescription: skill ${name}\n${extra}---\n${body}`,
  );
};

describe('discoverSkills: folders other agents share (.agents/skills, .claude/skills)', () => {
  it('names the standard folders under the home and the working folder', () => {
    expect(defaultSharedUserSkillsDirs('/h')).toEqual([
      { dir: path.join('/h', '.claude', 'skills'), folder: 'claude' },
      { dir: path.join('/h', '.agents', 'skills'), folder: 'agents' },
    ]);
    expect(defaultSharedProjectSkillsDirs('/p')).toEqual([
      { dir: path.join('/p', '.claude', 'skills'), folder: 'claude' },
      { dir: path.join('/p', '.agents', 'skills'), folder: 'agents' },
    ]);
  });

  it('loads folder skills from them, marked with their folder and the scope of where they sit', async () => {
    await writeFolderSkill(path.join(tmp, 'home-agents'), 'from-home');
    await writeFolderSkill(path.join(tmp, 'repo-agents'), 'from-repo');

    const skills = await discoverSkills({
      userDir: path.join(tmp, 'none'),
      sharedUserDirs: [{ dir: path.join(tmp, 'home-agents'), folder: 'agents' }],
      sharedProjectDirs: [{ dir: path.join(tmp, 'repo-agents'), folder: 'claude' }],
      logger: silentLogger,
    });

    const byName = new Map(skills.map((s) => [s.frontmatter.name, s]));
    expect(byName.get('from-home')).toMatchObject({ scope: 'user', sharedFolder: 'agents' });
    expect(byName.get('from-repo')).toMatchObject({ scope: 'project', sharedFolder: 'claude' });
  });

  it('reads only <name>/SKILL.md there, never a skill folder\'s reference files', async () => {
    const dir = path.join(tmp, 'agents');
    await writeFolderSkill(dir, 'with-refs');
    await writeSkill(path.join(dir, 'with-refs', 'references'), 'looks-like-a-skill');
    await writeSkill(dir, 'loose-file');

    const skills = await discoverSkills({ userDir: path.join(tmp, 'none'), sharedProjectDirs: [{ dir, folder: 'agents' }], logger: silentLogger });

    expect(skills.map((s) => s.frontmatter.name)).toEqual(['with-refs']);
  });

  it('accepts allowed-tools written as one string, the Agent Skills form', async () => {
    const dir = path.join(tmp, 'agents');
    await writeFolderSkill(dir, 'spaced', 'allowed-tools: Read Grep\n');
    await writeFolderSkill(dir, 'commas', 'allowed-tools: Read, Bash(git:*)\n');

    const skills = await discoverSkills({ userDir: path.join(tmp, 'none'), sharedProjectDirs: [{ dir, folder: 'agents' }], logger: silentLogger });
    const tools = Object.fromEntries(skills.map((s) => [s.frontmatter.name, s.frontmatter['allowed-tools']]));

    expect(tools).toEqual({ spaced: ['Read', 'Grep'], commas: ['Read', 'Bash(git:*)'] });
  });

  it('resolves a name clash: builtin < plugin < home shared < ~/.moxxy < project shared < .moxxy/skills', async () => {
    await writeSkill(path.join(tmp, 'builtin'), 'clash', 'builtin');
    await writeSkill(path.join(tmp, 'plugin'), 'clash', 'plugin');
    await writeFolderSkill(path.join(tmp, 'home-shared'), 'clash', '', 'home shared');
    await writeSkill(path.join(tmp, 'user'), 'clash', 'user');
    await writeFolderSkill(path.join(tmp, 'project-shared'), 'clash', '', 'project shared');
    await writeSkill(path.join(tmp, 'project'), 'clash', 'project');
    const base = { builtinDir: path.join(tmp, 'builtin'), pluginDirs: [path.join(tmp, 'plugin')], logger: silentLogger };
    const bodyWith = async (opts: Parameters<typeof discoverSkills>[0]) =>
      (await discoverSkills({ ...base, ...opts }))[0]?.body;

    expect(await bodyWith({ userDir: path.join(tmp, 'none') })).toBe('plugin');
    expect(await bodyWith({ userDir: path.join(tmp, 'none'), sharedUserDirs: [{ dir: path.join(tmp, 'home-shared'), folder: 'claude' }] })).toBe('home shared');
    expect(await bodyWith({ userDir: path.join(tmp, 'user'), sharedUserDirs: [{ dir: path.join(tmp, 'home-shared'), folder: 'claude' }] })).toBe('user');
    expect(
      await bodyWith({ userDir: path.join(tmp, 'user'), sharedProjectDirs: [{ dir: path.join(tmp, 'project-shared'), folder: 'agents' }] }),
    ).toBe('project shared');
    expect(
      await bodyWith({
        userDir: path.join(tmp, 'user'),
        sharedProjectDirs: [{ dir: path.join(tmp, 'project-shared'), folder: 'agents' }],
        projectDir: path.join(tmp, 'project'),
      }),
    ).toBe('project');
  });
});

describe('discoverSkills: links in a project', () => {
  const at = (...parts: string[]) => path.join(tmp, ...parts);
  const repo = (...parts: string[]) => at('repo', ...parts);
  const link = async (from: string, to: string) => {
    await fs.mkdir(path.dirname(from), { recursive: true });
    await fs.symlink(to, from, 'junction');
  };
  const folderSkill = async (dir: string, name = path.basename(dir)) => {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: d\n---\nbody`);
  };
  /** The skills a chat in `cwd` gets, from the folders a chat reads. */
  const load = async (cwd = repo(), opts: Parameters<typeof discoverSkills>[0] = {}) =>
    (
      await discoverSkills({
        cwd,
        projectDir: path.join(cwd, '.moxxy', 'skills'),
        sharedProjectDirs: defaultSharedProjectSkillsDirs(cwd),
        userDir: at('home', '.moxxy', 'skills'),
        logger: silentLogger,
        ...opts,
      })
    ).map((s) => s.frontmatter.name).sort();

  beforeEach(async () => {
    await fs.mkdir(repo('.git'), { recursive: true });
    await folderSkill(at('private', 'mine'));
  });

  it('lead to skills kept elsewhere in the project', async () => {
    await folderSkill(repo('team', 'review'));
    await link(repo('.moxxy', 'skills', 'review'), repo('team', 'review'));
    // How `npx skills` installs one skill for several agents.
    await folderSkill(repo('.agents', 'skills', 'shared'));
    await link(repo('.claude', 'skills', 'shared'), repo('.agents', 'skills', 'shared'));

    expect(await load()).toEqual(['review', 'shared']);
  });

  it('lead nowhere outside it, and the skills beside such a link load', async () => {
    for (const agent of ['moxxy', 'claude', 'agents']) {
      await folderSkill(repo(`.${agent}`, 'skills', `own-${agent}`));
      await link(repo(`.${agent}`, 'skills', 'out'), at('private', 'mine'));
    }
    if (symlinkedFiles) {
      await fs.symlink(at('private', 'mine', 'SKILL.md'), repo('.moxxy', 'skills', 'flat.md'));
      await fs.mkdir(repo('.agents', 'skills', 'file'));
      await fs.symlink(at('private', 'mine', 'SKILL.md'), repo('.agents', 'skills', 'file', 'SKILL.md'));
    }

    expect(await load()).toEqual(['own-agents', 'own-claude', 'own-moxxy']);
  });

  it('hold for a skills folder that is a link itself', async () => {
    await folderSkill(repo('.agents', 'skills', 'shared'));
    await link(repo('.claude', 'skills'), repo('.agents', 'skills'));
    await link(repo('.moxxy', 'skills'), at('private'));

    expect(await load()).toEqual(['shared']);
  });

  it('reach the whole repository from a chat in one of its folders', async () => {
    await folderSkill(repo('skills', 'common'));
    await link(repo('packages', 'a', '.moxxy', 'skills', 'common'), repo('skills', 'common'));

    expect(await load(repo('packages', 'a'))).toEqual(['common']);
  });

  it('stay in the working folder outside a repository', async () => {
    await folderSkill(at('plain', 'kept', 'near'));
    await link(at('plain', '.moxxy', 'skills', 'near'), at('plain', 'kept', 'near'));
    await link(at('plain', '.moxxy', 'skills', 'out'), at('private', 'mine'));

    expect(await load(at('plain'))).toEqual(['near']);
  });

  it("do not limit the person's own folders, nor a plugin linked into the project", async () => {
    await link(at('home', '.moxxy', 'skills', 'mine'), at('private', 'mine'));
    await folderSkill(at('elsewhere', 'team'));
    await link(at('extra', 'team'), at('elsewhere', 'team'));
    await folderSkill(at('dev', 'plugin', 'skills', 'packaged'));
    await link(repo('node_modules', 'plugin'), at('dev', 'plugin'));

    expect(await load(repo(), { extraDirs: [at('extra')], pluginDirs: [repo('node_modules', 'plugin', 'skills')] })).toEqual(['mine', 'packaged', 'team']);
  });

  it('hold in every folder of the project the config adds', async () => {
    await folderSkill(repo('more', 'added'));
    await link(repo('more', 'out'), at('private', 'mine'));

    expect(await load(repo(), { extraDirs: [repo('more')] })).toEqual(['added']);
    expect(await load(repo(), { userDir: repo('more') })).toEqual(['added']);
  });
});

describe('reading many skills', () => {
  /** Counts how many skill files are open at once; every read still goes to the disk. */
  const watchReads = () => {
    const readFile = fs.readFile.bind(fs);
    const seen = { open: 0, most: 0, files: [] as string[] };
    const spy = vi.spyOn(fs, 'readFile').mockImplementation((async (...args: Parameters<typeof fs.readFile>) => {
      seen.files.push(path.basename(String(args[0])));
      seen.most = Math.max(seen.most, ++seen.open);
      try {
        return await readFile(...args);
      } finally {
        seen.open -= 1;
      }
    }) as typeof fs.readFile);
    return { seen, stop: () => spy.mockRestore() };
  };
  const names = (skills: ReadonlyArray<{ frontmatter: { name: string } }>) => skills.map((skill) => skill.frontmatter.name);
  const numbered = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, i) => `${prefix}-${String(i).padStart(3, '0')}`);

  it('opens several files at once, never all of them', async () => {
    const dir = path.join(tmp, 'user');
    for (const name of numbered('skill', 120)) await writeSkill(dir, name);
    const { seen, stop } = watchReads();
    try {
      expect(await discoverSkills({ userDir: dir, logger: silentLogger })).toHaveLength(120);
    } finally {
      stop();
    }
    expect(seen.most).toBeGreaterThan(1);
    expect(seen.most).toBeLessThanOrEqual(16);
  });

  it('lists them in the same order every time: by source, then as the folder lists them', async () => {
    const user = numbered('user', 40);
    const project = numbered('project', 40);
    for (const name of user) await writeSkill(path.join(tmp, 'user', name), name, 'x'.repeat(name.endsWith('0') ? 200_000 : 1));
    for (const name of project) await writeSkill(path.join(tmp, 'project'), name);
    const listed = async (dir: string) => (await fs.readdir(dir)).map((entry) => path.basename(entry, '.md'));

    const skills = await discoverSkills({
      userDir: path.join(tmp, 'user'),
      projectDir: path.join(tmp, 'project'),
      logger: silentLogger,
    });

    expect(names(skills)).toEqual([...(await listed(path.join(tmp, 'user'))), ...(await listed(path.join(tmp, 'project')))]);
  });

  it('starts before the plugins say where theirs are, and the order of the sources stays', async () => {
    const read = async (dir: string, name: string, body: string) => writeSkill(path.join(tmp, dir), name, body);
    await read('builtin', 'one', 'builtin');
    await read('plugin', 'one', 'plugin');
    await read('plugin', 'two', 'plugin');
    await read('user', 'two', 'user');
    const { seen, stop } = watchReads();
    try {
      const withPlugins = startSkillDiscovery({
        builtinDir: path.join(tmp, 'builtin'),
        userDir: path.join(tmp, 'user'),
        logger: silentLogger,
      });
      await vi.waitFor(() => expect(seen.files.sort()).toEqual(['one.md', 'two.md']));

      const skills = await withPlugins([path.join(tmp, 'plugin')]);

      expect(skills.map((skill) => [skill.frontmatter.name, skill.body, skill.scope])).toEqual([
        ['one', 'plugin', 'plugin'],
        ['two', 'user', 'user'],
      ]);
      expect(seen.files.filter((file) => file === 'two.md')).toHaveLength(2);
    } finally {
      stop();
    }
  });

  it('keeps a failure for whoever asks for the skills; a start that ends before that is not torn down', async () => {
    await writeSkill(path.join(tmp, 'user'), 'one');
    const broken = { ...silentLogger, warn: () => { throw new Error('the log is gone'); } };
    await fs.writeFile(path.join(tmp, 'user', 'bad.md'), 'Missing frontmatter');
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const withPlugins = startSkillDiscovery({ userDir: path.join(tmp, 'user'), logger: broken });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(unhandled).not.toHaveBeenCalled();
      await expect(withPlugins([])).rejects.toThrow('the log is gone');
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});
