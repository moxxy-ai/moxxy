import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { LLMProvider, ProviderEvent } from '@moxxy/sdk';
import { Session } from '../session.js';
import { asSkillId, asToolCallId, asTurnId, defineProvider, definePlugin } from '@moxxy/sdk';
import { synthesizeSkill, buildSynthesizeSkillPlugin } from './synthesize.js';
import { removeDir } from '@moxxy/vitest-preset/fs';

const DRAFT_DELTA =
  '---\nname: refactor-component\ndescription: Split a large React component.\ntriggers: ["refactor", "split"]\nallowed-tools: [Read, Edit]\n---\n# Steps\n\n1. Read the file.\n2. Identify boundaries.\n3. Edit into pieces.\n';

class InlineProvider implements LLMProvider {
  readonly name = 'inline';
  readonly models = [{ id: 'inline-1', contextWindow: 100_000, maxOutputTokens: 2000, supportsTools: true, supportsStreaming: true }];
  private cursor = 0;
  constructor(private readonly scripts: ReadonlyArray<ReadonlyArray<ProviderEvent>>) {}
  async *stream(): AsyncIterable<ProviderEvent> {
    const reply = this.scripts[this.cursor++];
    if (!reply) throw new Error('InlineProvider: no script left');
    for (const e of reply) yield e;
  }
  async countTokens(): Promise<number> { return 0; }
}

const draftReply = (): ReadonlyArray<ProviderEvent> => [
  { type: 'message_start', model: 'inline-1' },
  { type: 'text_delta', delta: DRAFT_DELTA },
  { type: 'message_end', stopReason: 'end_turn' },
];

let tmp: string;

const newSessionWithProvider = (provider: InlineProvider, cwd = '/tmp') => {
  const session = new Session({ cwd, silent: true });
  const providerPlugin = definePlugin({
    name: 'shim',
    providers: [
      defineProvider({ name: provider.name, models: [...provider.models], createClient: () => provider }),
    ],
  });
  session.pluginHost.registerStatic(providerPlugin);
  session.providers.setActive(provider.name);
  return session;
};

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'mox-synth-'));
});
afterEach(async () => {
  await removeDir(tmp);
});

describe('synthesizeSkill', () => {
  it('drafts a skill, writes it, registers, and emits SkillCreatedEvent', async () => {
    const provider = new InlineProvider([draftReply()]);
    const session = newSessionWithProvider(provider);

    const result = await synthesizeSkill(session, 'split component up', 'user', {
      userDir: path.join(tmp, 'skills'),
      auditPath: path.join(tmp, 'audit.jsonl'),
    });

    expect(result.scope).toBe('user');
    expect(result.skill.frontmatter.name).toBe('refactor-component');
    expect(result.path).toContain(path.join(tmp, 'skills'));

    const written = await fs.readFile(result.path, 'utf8');
    expect(written).toContain('refactor-component');

    expect(session.skills.byName('refactor-component')).toBeDefined();

    const createdEvents = session.log.ofType('skill_created');
    expect(createdEvents).toHaveLength(1);
    expect(createdEvents[0].name).toBe('refactor-component');

    const audit = await fs.readFile(path.join(tmp, 'audit.jsonl'), 'utf8');
    expect(audit).toContain('refactor-component');
  });

  it('stamps skill_created with the active turnId, not a fresh orphan turn', async () => {
    const provider = new InlineProvider([draftReply()]);
    const session = newSessionWithProvider(provider);
    const turnId = asTurnId('active-turn-1');

    await synthesizeSkill(
      session,
      'split component up',
      'user',
      { userDir: path.join(tmp, 'skills'), auditPath: path.join(tmp, 'audit.jsonl') },
      turnId,
    );

    const createdEvents = session.log.ofType('skill_created');
    expect(createdEvents).toHaveLength(1);
    // Must carry the active turn's id so run-turn's per-turn subscriber filter
    // (event.turnId !== turnId → drop) doesn't discard it. A fresh startTurn()
    // id would never match the running turn.
    expect(createdEvents[0].turnId).toBe(turnId);
  });

  it('uses project dir when scope=project', async () => {
    const provider = new InlineProvider([draftReply()]);
    const session = newSessionWithProvider(provider);

    const result = await synthesizeSkill(session, 'do x', 'project', {
      projectDir: path.join(tmp, 'project/.moxxy/skills'),
      auditPath: path.join(tmp, 'audit.jsonl'),
    });
    expect(result.scope).toBe('project');
    expect(result.path).toContain(path.join(tmp, 'project/.moxxy/skills'));
  });

  it("writes nothing where a link takes the project's folder out of the project", async () => {
    const project = path.join(tmp, 'project');
    const elsewhere = path.join(tmp, 'elsewhere');
    await fs.mkdir(project);
    await fs.mkdir(elsewhere);
    await fs.symlink(elsewhere, path.join(project, '.moxxy'), 'junction');
    const session = newSessionWithProvider(new InlineProvider([]), project);

    await expect(synthesizeSkill(session, 'do x', 'project', { auditPath: path.join(tmp, 'audit.jsonl') })).rejects.toThrow(/outside the project/);
    expect(await fs.readdir(elsewhere)).toEqual([]);
  });

  it('writes to a folder the person named in their own settings, wherever it is', async () => {
    const project = path.join(tmp, 'project');
    await fs.mkdir(project);
    const projectDir = path.join(tmp, 'team', 'skills');
    const session = newSessionWithProvider(new InlineProvider([draftReply()]), project);

    const { path: written } = await synthesizeSkill(session, 'do x', 'project', { projectDir, auditPath: path.join(tmp, 'audit.jsonl') });

    expect(path.dirname(written)).toBe(projectDir);
  });

  it('avoids overwriting existing files with -2 suffix', async () => {
    const provider = new InlineProvider([draftReply(), draftReply()]);
    const session = newSessionWithProvider(provider);

    const a = await synthesizeSkill(session, 'first', 'user', {
      userDir: path.join(tmp, 'skills'),
      auditPath: path.join(tmp, 'audit.jsonl'),
    });
    const b = await synthesizeSkill(session, 'second', 'user', {
      userDir: path.join(tmp, 'skills'),
      auditPath: path.join(tmp, 'audit.jsonl'),
    });
    expect(b.path).not.toBe(a.path);
    expect(b.path).toMatch(/-2\.md$/);
  });

  it('does not overwrite a same-slug file already on disk (atomic wx create)', async () => {
    const provider = new InlineProvider([draftReply()]);
    const session = newSessionWithProvider(provider);
    const skillsDir = path.join(tmp, 'skills');
    await fs.mkdir(skillsDir, { recursive: true });
    // Pre-existing skill file with the slug that this synthesis will produce.
    const squatted = path.join(skillsDir, 'refactor-component.md');
    await fs.writeFile(squatted, 'PRE-EXISTING — MUST NOT BE TRUNCATED');

    const result = await synthesizeSkill(session, 'split component up', 'user', {
      userDir: skillsDir,
      auditPath: path.join(tmp, 'audit.jsonl'),
    });

    // The pre-existing file is untouched and the new skill landed on a bumped name.
    expect(await fs.readFile(squatted, 'utf8')).toBe('PRE-EXISTING — MUST NOT BE TRUNCATED');
    expect(result.path).toMatch(/-2\.md$/);
  });

  it('still returns the created skill when the audit append fails (audit is best-effort)', async () => {
    const provider = new InlineProvider([draftReply()]);
    const session = newSessionWithProvider(provider);
    // Make the audit path unwritable by planting a FILE where its parent dir
    // must be — appendAudit's mkdir(dirname) then throws ENOTDIR/EEXIST.
    const blocker = path.join(tmp, 'blocker');
    await fs.writeFile(blocker, 'i am a file, not a directory');
    const auditPath = path.join(blocker, 'created.jsonl');

    const result = await synthesizeSkill(session, 'split component up', 'user', {
      userDir: path.join(tmp, 'skills'),
      auditPath,
    });

    // The skill is the product — it was written, registered, and returned despite
    // the telemetry write failing.
    expect(result.skill.frontmatter.name).toBe('refactor-component');
    expect(await fs.readFile(result.path, 'utf8')).toContain('refactor-component');
    expect(session.skills.byName('refactor-component')).toBeDefined();
  });

  it('caps the audit JSONL at MAX_AUDIT_LINES', async () => {
    const auditPath = path.join(tmp, 'audit.jsonl');
    // Seed the audit with way more than the cap.
    const seed = Array.from({ length: 2100 }, (_, i) => JSON.stringify({ n: i })).join('\n') + '\n';
    await fs.writeFile(auditPath, seed);

    const provider = new InlineProvider([draftReply()]);
    const session = newSessionWithProvider(provider);
    await synthesizeSkill(session, 'split component up', 'user', {
      userDir: path.join(tmp, 'skills'),
      auditPath,
    });

    const lines = (await fs.readFile(auditPath, 'utf8')).split('\n').filter((l) => l.length > 0);
    expect(lines.length).toBeLessThanOrEqual(2000);
    // The most-recent line is the one we just appended (the skill slug).
    expect(lines[lines.length - 1]).toContain('refactor-component');
  });
});

describe('buildSynthesizeSkillPlugin', () => {
  it('registers synthesize_skill and reload_skills tools', () => {
    const provider = new InlineProvider([]);
    const session = newSessionWithProvider(provider);
    const plugin = buildSynthesizeSkillPlugin(session);
    session.pluginHost.registerStatic(plugin);
    expect(session.tools.has('synthesize_skill')).toBe(true);
    expect(session.tools.has('reload_skills')).toBe(true);
  });

  it('load_tool accepts a family written as prefix* and names what it loaded', async () => {
    const session = newSessionWithProvider(new InlineProvider([]));
    session.pluginHost.registerStatic(buildSynthesizeSkillPlugin(session));
    const ctx = { turnId: 't', sessionId: String(session.id), callId: 'c1' };

    const out = await session.tools.execute('load_tool', { name: 'load_*' }, session.signal, ctx);

    expect(out).toMatchObject({ loaded: true, tools: ['load_skill', 'load_tool'] });
    await expect(session.tools.execute('load_tool', { name: 'nothing_*' }, session.signal, ctx)).rejects.toThrow(/no tool/);
  });

  it('load_skill emits skill_invoked with the active turnId from ctx', async () => {
    const provider = new InlineProvider([]);
    const session = newSessionWithProvider(provider);
    session.pluginHost.registerStatic(buildSynthesizeSkillPlugin(session));
    // A pre-authored skill load_skill can resolve.
    session.skills.register({
      id: asSkillId('user/demo'),
      path: '/demo.md',
      scope: 'user',
      frontmatter: { name: 'demo', description: 'd' },
      body: 'steps',
    });

    const turnId = asTurnId('active-turn-2');
    // Drive the tool through the registry exactly as the loop does: the
    // ToolContext is built with the running turn's id, so the handler must
    // stamp skill_invoked with THAT id (not a fresh startTurn() orphan that the
    // run-turn subscriber filter would drop).
    await session.tools.execute(
      'load_skill',
      { name: 'demo' },
      session.signal,
      { turnId: String(turnId), sessionId: String(session.id), callId: 'c1' },
    );

    const invoked = session.log.ofType('skill_invoked');
    expect(invoked).toHaveLength(1);
    expect(invoked[0].turnId).toBe(turnId);
  });
});

describe('reading a skill', () => {
  it('never asks the person: it only reads what is already loaded', async () => {
    const session = newSessionWithProvider(new InlineProvider([]));
    session.pluginHost.registerStatic(buildSynthesizeSkillPlugin(session));
    const asked: string[] = [];
    session.setPermissionResolver({ name: 'person', check: async (call) => (asked.push(call.name), { mode: 'deny', reason: 'no' }) });

    const decision = await session.resolver.check({ callId: asToolCallId('c1'), name: 'load_skill', input: { name: 'demo' } }, { sessionId: String(session.id) });

    expect(decision.mode).toBe('allow');
    expect(asked).toEqual([]);
  });
});

describe('skill folders read again before a turn', () => {
  async function sessionWithSkillSavedLater(rescanBeforeTurns: boolean): Promise<Session> {
    const session = newSessionWithProvider(new InlineProvider([]), path.join(tmp, 'project'));
    session.pluginHost.registerStatic(
      buildSynthesizeSkillPlugin(session, { userDir: path.join(tmp, 'user'), projectDir: path.join(tmp, 'project'), rescanBeforeTurns }),
    );
    await fs.mkdir(path.join(tmp, 'project'), { recursive: true });
    await fs.writeFile(path.join(tmp, 'project', 'weekly-report.md'), '---\nname: weekly-report\ndescription: Write the weekly report\n---\nsteps\n');
    return session;
  }

  it('finds a skill saved during the conversation, whatever model runs the turn', async () => {
    const session = await sessionWithSkillSavedLater(true);

    await session.refreshSkills?.();

    expect(session.skills.byName('weekly-report')).toBeDefined();
  });

  it('keeps the links of the project inside it, as at the start of the chat', async () => {
    const session = await sessionWithSkillSavedLater(true);
    await fs.mkdir(path.join(tmp, 'private', 'mine'), { recursive: true });
    await fs.writeFile(path.join(tmp, 'private', 'mine', 'SKILL.md'), '---\nname: mine\ndescription: d\n---\nbody\n');
    await fs.symlink(path.join(tmp, 'private', 'mine'), path.join(tmp, 'project', 'mine'), 'junction');

    await session.refreshSkills?.();

    expect(session.skills.byName('weekly-report')).toBeDefined();
    expect(session.skills.byName('mine')).toBeUndefined();
  });

  it('reads nothing again unless asked to, since the rescan replaces skills registered in memory alone', async () => {
    expect((await sessionWithSkillSavedLater(false)).refreshSkills).toBeUndefined();
  });
});

describe("load_skill and a skill's own files", () => {
  const load = async (file: string) => {
    const session = newSessionWithProvider(new InlineProvider([]));
    session.pluginHost.registerStatic(buildSynthesizeSkillPlugin(session));
    session.skills.register({ id: asSkillId('user/charts'), path: file, scope: 'user', frontmatter: { name: 'charts', description: 'd' }, body: 'Read `references/colors.md`.' });
    return (await session.tools.execute('load_skill', { name: 'charts' }, session.signal, { turnId: 't', sessionId: String(session.id), callId: 'c1' })) as { body: string };
  };

  it('says which folder they are in, for a skill that is a folder', async () => {
    const folder = path.join(tmp, 'charts');

    const { body } = await load(path.join(folder, 'SKILL.md'));

    expect(body).toContain(folder);
    expect(body.endsWith('Read `references/colors.md`.')).toBe(true);
  });

  it('leaves the text of a flat skill file as it is', async () => {
    expect((await load(path.join(tmp, 'charts.md'))).body).toBe('Read `references/colors.md`.');
  });
});

describe('reload_skills and the skills plugins ship', () => {
  it('keeps the skills of a loaded plugin when the skills are read again', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'moxxy-plugin-skills-'));
    try {
      await fs.mkdir(path.join(root, 'pkg', 'skills'), { recursive: true });
      await fs.writeFile(
        path.join(root, 'pkg', 'skills', 'computer-control.md'),
        '---\nname: computer-control\ndescription: Operate desktop apps\nlabel: Computer Use\n---\nbody\n',
      );
      const session = newSessionWithProvider(new InlineProvider([]));
      session.pluginHost.registerDiscovered(definePlugin({ name: 'computer' }), {
        entry: './dist/index.js',
        skills: './skills',
        packageName: '@moxxy/plugin-computer-control',
        packageVersion: '1.0.0',
        packagePath: path.join(root, 'pkg'),
      });
      session.pluginHost.registerStatic(
        buildSynthesizeSkillPlugin(session, { userDir: path.join(root, 'user'), projectDir: path.join(root, 'project') }),
      );

      await session.tools.execute('reload_skills', {}, session.signal, { turnId: 't', sessionId: String(session.id), callId: 'c1' });

      expect(session.skills.byName('computer-control')).toMatchObject({ scope: 'plugin', frontmatter: { label: 'Computer Use' } });
    } finally {
      await removeDir(root);
    }
  });

  it('keeps the skills of the shared .agents/.claude folders when the skills are read again', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'moxxy-shared-skills-'));
    try {
      await fs.mkdir(path.join(root, 'agents', 'deploy'), { recursive: true });
      await fs.writeFile(path.join(root, 'agents', 'deploy', 'SKILL.md'), '---\nname: deploy\ndescription: Ship it\n---\nbody\n');
      const session = newSessionWithProvider(new InlineProvider([]));
      session.pluginHost.registerStatic(
        buildSynthesizeSkillPlugin(session, {
          userDir: path.join(root, 'user'),
          projectDir: path.join(root, 'project'),
          sharedProjectDirs: [{ dir: path.join(root, 'agents'), folder: 'agents' }],
        }),
      );

      await session.tools.execute('reload_skills', {}, session.signal, { turnId: 't', sessionId: String(session.id), callId: 'c1' });

      expect(session.skills.byName('deploy')).toMatchObject({ scope: 'project', sharedFolder: 'agents' });
    } finally {
      await removeDir(root);
    }
  });
});
