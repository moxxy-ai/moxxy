/**
 * The Moxxy skills a vendor agent is offered over MCP: which ones, how the one
 * tool that reads them looks, and what a call returns.
 */
import { describe, expect, it } from 'vitest';
import type { AgentStepHost, AgentToolCall, Skill, SkillFrontmatter, SkillScope } from '@moxxy/sdk';
import { sameSkills, skillsForAgent, skillsLeftToAgent, skillTool } from './agent-skills.js';
import { idleToolsHandler, moxxyToolsHandler } from './moxxy-tools.js';

function skill(name: string, scope: SkillScope, extra: Partial<SkillFrontmatter> = {}, body = `Steps for ${name}.`): Skill {
  return {
    id: name as Skill['id'],
    path: `/skills/${name}.md`,
    scope,
    frontmatter: { name, description: `About ${name}`, ...extra },
    body,
  };
}

const deploy = skill('deploy-staging', 'project');
const invoices = skill('monthly-invoices', 'user');
const browser = skill('browser', 'builtin', { label: 'Moxxy Browser', 'allowed-tools': ['browser_click', 'web_fetch'] });
const computer = skill('computer-control', 'plugin', { label: 'Computer Use', 'allowed-tools': ['computer_click'] });
const scheduling = skill('scheduling', 'builtin', { 'allowed-tools': ['schedule_create'] });
const oauth = skill('oauth-flow', 'plugin', { 'allowed-tools': ['oauth_authorize'] });
const names = (skills: ReadonlyArray<Skill>) => skills.map((entry) => entry.frontmatter.name);

describe('the Moxxy skills offered to an agent', () => {
  it("are the person's own, from the project and from their user folder", () => {
    expect(names(skillsForAgent([deploy, invoices, scheduling, oauth], ['schedule_create', 'oauth_authorize'], [], []))).toEqual([
      'deploy-staging',
      'monthly-invoices',
    ]);
  });

  it('leave out skills from a shared folder the agent reads itself, and offer the ones it does not', () => {
    const fromClaude = { ...skill('from-claude-folder', 'project'), sharedFolder: 'claude' as const };
    const fromAgents = { ...skill('from-agents-folder', 'user'), sharedFolder: 'agents' as const };
    const all = [deploy, fromClaude, fromAgents];
    // Claude Code reads .claude/skills, Codex .agents/skills, OpenCode both.
    expect(names(skillsForAgent(all, [], [], ['claude']))).toEqual(['deploy-staging', 'from-agents-folder']);
    expect(names(skillsForAgent(all, [], [], ['agents']))).toEqual(['deploy-staging', 'from-claude-folder']);
    expect(names(skillsForAgent(all, [], [], ['claude', 'agents']))).toEqual(['deploy-staging']);
  });

  it('add the skill of a Moxxy feature whose tools the agent is lent', () => {
    expect(names(skillsForAgent([deploy, browser, computer], ['browser_click', 'browser_type'], [], []))).toEqual(['deploy-staging', 'browser']);
  });

  it('add the skills of a plugin the person installed, as far as the tools they name are lent', () => {
    const added = { ...skill('house-style', 'plugin'), plugin: 'acme-moxxy-plugin' };
    const withTool = { ...skill('stock-check', 'plugin', { 'allowed-tools': ['stock_lookup'] }), plugin: '@acme/stock' };
    const shipped = { ...oauth, plugin: '@moxxy/plugin-oauth' };

    expect(names(skillsForAgent([added, withTool, shipped], ['stock_lookup', 'oauth_authorize'], [], []))).toEqual(['house-style', 'stock-check']);
    expect(names(skillsForAgent([added, withTool, shipped], [], [], []))).toEqual(['house-style']);
  });

  it("put the project's skills first, then the person's, then the rest", () => {
    expect(names(skillsForAgent([browser, invoices, deploy], ['browser_click'], [], []))).toEqual(['deploy-staging', 'monthly-invoices', 'browser']);
  });

  it("leave a skill to the agent when it has one of that name itself", () => {
    const added = { ...skill('house-style', 'plugin'), plugin: 'acme-moxxy-plugin' };

    expect(names(skillsForAgent([deploy, invoices, added], [], ['Deploy-Staging', 'house-style'], []))).toEqual(['monthly-invoices']);
  });

  it("keep a Moxxy feature's skill beside an agent's own of that name, which is about the agent's own tools (OpenCode's `browser`)", () => {
    expect(names(skillsForAgent([computer, browser], ['browser_click', 'computer_click'], ['browser', 'computer-control'], []))).toEqual([
      'computer-control',
      'browser',
    ]);
    expect(names(skillsForAgent([browser], [], ['browser'], []))).toEqual([]);
  });

  it("leave a skill the person wrote in a feature's place to the agent's own of that name", () => {
    const own = skill('browser', 'user', { label: 'Moxxy Browser', 'allowed-tools': ['browser_click'] });

    expect(names(skillsForAgent([own], ['browser_click'], ['browser'], []))).toEqual([]);
  });
});

describe('the tool through which the agent reads a Moxxy skill', () => {
  it('lists each skill by name with what it is for', () => {
    const tool = skillTool([deploy, invoices]);

    expect(tool?.name).toBe('load_skill');
    expect(tool?.description).toContain('- deploy-staging: About deploy-staging');
    expect(tool?.description).toContain('- monthly-invoices: About monthly-invoices');
    expect(tool?.inputSchema).toMatchObject({ type: 'object', properties: { name: { type: 'string' } } });
  });

  it('loads upfront in an agent that otherwise shows tools only once it searches for them (Claude Code)', () => {
    expect(skillTool([deploy])?._meta).toEqual({ 'anthropic/alwaysLoad': true });
  });

  it('points at the current list, since an agent may keep the description it read first (Claude Code)', () => {
    expect(skillTool([deploy])?.description).toMatch(/added later.*call this with no name for the current list/);
  });

  it('is not there when no skill is offered', () => {
    expect(skillTool([])).toBeUndefined();
  });

  const nameHint = (skills: ReadonlyArray<Skill>) =>
    (skillTool(skills)?.inputSchema as { properties: { name: { description: string } } }).properties.name.description;
  const manySkills = (count: number) =>
    Array.from({ length: count }, (_, n) => skill(`skill-${n}`, 'user', { description: `Number ${n}: ${'what it does in many words, '.repeat(6)}` }));

  it('stays short enough for an agent that cuts long descriptions, and names every other skill in its input', () => {
    const many = manySkills(80);
    const description = skillTool(many)?.description ?? '';

    expect(description.length).toBeLessThanOrEqual(2000);
    expect(description).toContain('- skill-0: ');
    expect(description).toMatch(/and \d+ more, listed under `name`/);
    for (const { frontmatter } of many) {
      const entry = `- ${frontmatter.name}: ${frontmatter.description.slice(0, 20)}`;
      expect([description.includes(entry), nameHint(many).includes(entry)].filter(Boolean)).toHaveLength(1);
    }
    expect(nameHint(many).length).toBeLessThanOrEqual(8000);
  });

  it('points at the full list when even the names are too many', () => {
    const hint = nameHint(manySkills(900));

    expect(hint.length).toBeLessThanOrEqual(8000);
    expect(hint).toMatch(/and \d+ more: call this with no name for the full list/);
  });

  it('lists nothing in its input when the description holds every skill', () => {
    expect(nameHint([deploy, invoices])).not.toContain('deploy-staging');
  });
});

describe('an agent that keeps MCP tools out of its prompt (OpenCode 2)', () => {
  const IN_INSTRUCTIONS = { executeNamespace: 'moxxy' };

  it('is told the skills in the instructions it reads as it connects', () => {
    const instructions = idleToolsHandler([], [deploy, invoices], IN_INSTRUCTIONS).instructions ?? '';

    expect(instructions).toContain('load_skill');
    expect(instructions).toContain('- deploy-staging: About deploy-staging');
    expect(instructions).toContain('- monthly-invoices: About monthly-invoices');
    expect(idleToolsHandler([], [deploy]).instructions).not.toContain('deploy-staging');
    expect(idleToolsHandler([], [], IN_INSTRUCTIONS).instructions).not.toContain('load_skill');
  });

  it("is told how to reach Moxxy's tools through its own `execute`, by the name the server has there", () => {
    const told = idleToolsHandler([], [], { executeNamespace: 'moxxy' }).instructions ?? '';

    expect(told).toContain('await tools.moxxy.<name>({...})');
    expect(told).toContain('search({ query: "<name>", namespace: "moxxy" })');
    expect(told).toMatch(/In plan mode, first read the files .* then hand it over through `plan_complete`/);
    expect(idleToolsHandler([], []).instructions).not.toContain('execute');
    expect(idleToolsHandler([], [], { catalog: true }).instructions).not.toContain('execute');
  });

  it('is told every one of very many skills, in fewer words each', () => {
    const many = Array.from({ length: 80 }, (_, n) => skill(`skill-${n}`, 'user', { description: 'what it does in many words, '.repeat(9) }));
    const plain = idleToolsHandler([], [], IN_INSTRUCTIONS).instructions ?? '';
    const instructions = idleToolsHandler([], many, IN_INSTRUCTIONS).instructions ?? '';

    for (const { frontmatter } of many) expect(instructions).toContain(`- ${frontmatter.name}: what it does`);
    expect(instructions.length - plain.length).toBeLessThan(9000);
  });
});

describe('the agent reading a Moxxy skill', () => {
  const signal = new AbortController().signal;

  function hostLoading(): { host: Pick<AgentStepHost, 'runTool'>; calls: AgentToolCall[] } {
    const calls: AgentToolCall[] = [];
    return {
      calls,
      host: {
        runTool: async (call) => {
          calls.push(call);
          const name = (call.input as { name: string }).name;
          return { ok: true, output: { name, description: `About ${name}`, scope: 'project', allowedTools: null, body: `Steps for ${name}.` } };
        },
      },
    };
  }

  it("runs Moxxy's load_skill in the turn and hands back the skill's instructions", async () => {
    const { host, calls } = hostLoading();
    const handler = moxxyToolsHandler([], host, [deploy]);

    const result = await handler.call('load_skill', { name: 'deploy-staging' }, signal);

    expect(handler.list().map((tool) => tool.name)).toEqual(['load_skill']);
    expect(calls).toEqual([expect.objectContaining({ name: 'load_skill', input: { name: 'deploy-staging' } })]);
    expect(result.isError).toBeUndefined();
    expect(result.content[0]).toMatchObject({ type: 'text', text: expect.stringContaining('Steps for deploy-staging.') });
  });

  it('gets the full list when it asks with no name, without running anything', async () => {
    const { host, calls } = hostLoading();
    const result = await moxxyToolsHandler([], host, [deploy, invoices]).call('load_skill', {}, signal);

    expect(calls).toEqual([]);
    expect(result.content[0]).toMatchObject({ text: expect.stringContaining('- monthly-invoices: About monthly-invoices') });
  });

  it('is told which skills there are when it names one it was not offered', async () => {
    const { host, calls } = hostLoading();
    const result = await moxxyToolsHandler([], host, [deploy]).call('load_skill', { name: 'scheduling' }, signal);

    expect(calls).toEqual([]);
    expect(result).toEqual({ content: [{ type: 'text', text: expect.stringMatching(/No Moxxy skill is named "scheduling".*deploy-staging/s) }], isError: true });
  });

  it('is sent to its own skills when it looks here for one it reads itself', async () => {
    const result = await moxxyToolsHandler([], hostLoading().host, [deploy]).call('load_skill', { name: 'from-claude-folder' }, signal);

    expect(result.content[0]).toMatchObject({ text: expect.stringMatching(/one of your own skills.*open it with your own skill tool/) });
  });

  it('gets one it reads itself too when it looks for it here, though it is not listed', async () => {
    const own = { ...skill('from-claude-folder', 'project'), sharedFolder: 'claude' as const };
    const offered = skillsForAgent([deploy, invoices, own, scheduling], [], ['monthly-invoices'], ['claude']);
    const leftToAgent = skillsLeftToAgent([deploy, invoices, own, scheduling], [], offered);
    const handler = moxxyToolsHandler([], hostLoading().host, offered, { leftToAgent });

    expect(names(offered)).toEqual(['deploy-staging']);
    expect(names(leftToAgent)).toEqual(['from-claude-folder', 'monthly-invoices']);
    expect(handler.list()[0]?.description).not.toContain('from-claude-folder');
    for (const name of names(leftToAgent)) {
      expect(await handler.call('load_skill', { name }, signal)).toEqual({ content: [{ type: 'text', text: expect.stringContaining(`Steps for ${name}.`) }] });
    }
  });

  it('sees the same skills between turns, where nothing runs', async () => {
    const handler = idleToolsHandler([], [deploy]);

    expect(handler.list().map((tool) => tool.name)).toEqual(['load_skill']);
    expect((await handler.call('load_skill', { name: 'deploy-staging' }, signal)).isError).toBe(true);
  });
});

describe('two offers of skills', () => {
  it('read the same when they hold the same skills, described the same', () => {
    const edited = { ...deploy, body: 'New steps.' };
    const redescribed = { ...deploy, frontmatter: { ...deploy.frontmatter, description: 'Ship it' } };

    expect(sameSkills([deploy, invoices], [edited, invoices])).toBe(true);
    expect(sameSkills([deploy], [redescribed])).toBe(false);
    expect(sameSkills([deploy], [deploy, invoices])).toBe(false);
  });
});
