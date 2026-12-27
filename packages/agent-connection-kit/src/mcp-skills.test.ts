/**
 * Moxxy's skills for an agent that opens the skills of an MCP server with its
 * own skill tool (OpenCode 2): the MCP Skills extension
 * (skills.extensions.modelcontextprotocol.io), read by the real MCP client.
 */
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ResourceListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import type { AgentToolCall, AgentToolOutcome, Skill } from '@moxxy/sdk';
import { z } from 'zod/v3';
import { SKILLS_EXTENSION, startMoxxyMcpServer, type MoxxyMcpServer } from './mcp-server.js';
import { idleToolsHandler, moxxyToolsHandler } from './moxxy-tools.js';

const OPENCODE = { executeNamespace: 'moxxy' };
const servers: MoxxyMcpServer[] = [];
const clients: Client[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

const skill = (name: string, over: Partial<Skill> & { readonly description?: string } = {}): Skill => {
  const { description = `About ${name}`, ...rest } = over;
  return { id: name as Skill['id'], path: `/skills/${name}.md`, scope: 'user', frontmatter: { name, description }, body: `Steps for ${name}.`, ...rest };
};
const invoices = skill('monthly-invoices');
const deploy = skill('deploy-staging');

/** Moxxy's server with a turn running, which records what the turn was asked to run. */
async function serve(skills: ReadonlyArray<Skill>, outcome?: AgentToolOutcome) {
  const calls: AgentToolCall[] = [];
  const runTool = async (call: AgentToolCall): Promise<AgentToolOutcome> => {
    calls.push(call);
    return outcome ?? { ok: true, output: { body: 'read by the turn' } };
  };
  const server = await startMoxxyMcpServer({ handler: moxxyToolsHandler([], { runTool }, skills, OPENCODE) });
  servers.push(server);
  return { server, calls, runTool };
}

async function connect(server: MoxxyMcpServer, takesSkills = true): Promise<Client> {
  const client = new Client({ name: 'opencode', version: '2.6.7' }, { capabilities: takesSkills ? { extensions: { [SKILLS_EXTENSION]: {} } } : {} });
  await client.connect(new StreamableHTTPClientTransport(new URL(server.url), { requestInit: { headers: { Authorization: server.authorization } } }));
  clients.push(client);
  return client;
}

const entry = z.object({
  uri: z.string(),
  frontmatter: z.record(z.string(), z.unknown()),
  resources: z.array(z.object({ uri: z.string(), digest: z.string(), size: z.number() })),
});
const listOf = async (client: Client) => (await client.request({ method: 'skills/list' }, z.object({ skills: z.array(entry), ttlMs: z.number(), cacheScope: z.string() }))).skills;
const textOf = async (client: Client, uri: string) => (await client.readResource({ uri })).contents.map((content) => ('text' in content ? content.text : ''))[0] ?? '';

describe("Moxxy's skills for an agent that takes skills from an MCP server", () => {
  it('are listed as its own would be, by name and description', async () => {
    const { server } = await serve([invoices, deploy]);
    const client = await connect(server);

    expect(client.getServerCapabilities()).toMatchObject({ resources: { listChanged: true }, extensions: { [SKILLS_EXTENSION]: {} } });
    expect((await listOf(client)).map(({ uri, frontmatter }) => [uri, frontmatter])).toEqual([
      ['skill://monthly-invoices/SKILL.md', { name: 'monthly-invoices', description: 'About monthly-invoices' }],
      ['skill://deploy-staging/SKILL.md', { name: 'deploy-staging', description: 'About deploy-staging' }],
    ]);
  });

  it('are read as a SKILL.md, with the size and digest the list gives', async () => {
    const { server } = await serve([skill('invoices', { path: '/skills/invoices/SKILL.md', description: 'Says "paid": yes\n# no' })]);
    const client = await connect(server);
    const [listed] = await listOf(client);

    const text = await textOf(client, listed!.uri);

    expect(text.startsWith('---\nname: "invoices"\ndescription: "Says \\"paid\\": yes # no"\n---\n')).toBe(true);
    expect(text).toContain('Steps for invoices.');
    expect(text).toContain("This skill's folder: /skills/invoices");
    expect(listed!.resources).toEqual([
      { uri: listed!.uri, size: Buffer.byteLength(text), digest: `sha256:${createHash('sha256').update(text).digest('hex')}` },
    ]);
  });

  it("are read by Moxxy's load_skill in the turn, so the conversation shows which one was used", async () => {
    const { server, calls } = await serve([invoices]);
    const client = await connect(server);

    await textOf(client, 'skill://monthly-invoices/SKILL.md');

    expect(calls).toEqual([expect.objectContaining({ name: 'load_skill', input: { name: 'monthly-invoices' } })]);
  });

  it('are not read when the turn refuses, nor one Moxxy does not have', async () => {
    const { server } = await serve([invoices], { ok: false, message: 'No Moxxy turn is running, so the tool cannot run now.' });
    const client = await connect(server);

    await expect(client.readResource({ uri: 'skill://monthly-invoices/SKILL.md' })).rejects.toThrow(/No Moxxy turn is running/);
    await expect(client.readResource({ uri: 'skill://other/SKILL.md' })).rejects.toThrow(/skill:\/\/other\/SKILL\.md/);
  });

  it('are described one by one when asked about', async () => {
    const { server } = await serve([invoices, deploy]);
    const client = await connect(server);
    const get = (uri: string) => client.request({ method: 'skills/get', params: { uri } }, z.object({ skill: entry }));

    expect((await get('skill://deploy-staging/SKILL.md')).skill).toEqual((await listOf(client))[1]);
    await expect(get('skill://other/SKILL.md')).rejects.toThrow(/skill:\/\/other\/SKILL\.md/);
  });

  it('are not listed a second time in the instructions', async () => {
    const { server } = await serve([invoices]);

    expect((await connect(server)).getInstructions()).not.toContain('monthly-invoices');
    expect((await connect(server)).getInstructions()).toContain('moxxy:<name>');
  });

  it('are spoken of only when there is one to open', async () => {
    const told = async (...skills: Skill[]) => (await connect((await serve(skills)).server)).getInstructions();

    expect(await told()).not.toContain('moxxy:<name>');
    expect(await told(skill('double--hyphen'))).not.toContain('moxxy:<name>');
  });

  it('stay in the instructions for an agent that does not take skills from a server', async () => {
    const { server } = await serve([invoices]);
    const client = await connect(server, false);

    expect(client.getInstructions()).toContain('- monthly-invoices: About monthly-invoices');
    expect(client.getServerCapabilities()?.extensions).toBeUndefined();
    expect(client.getServerCapabilities()?.resources).toBeUndefined();
  });

  it('are named in the instructions when their name is not one such an agent takes', async () => {
    const { server } = await serve([invoices, skill('double--hyphen'), skill('x'.repeat(65))]);
    const client = await connect(server);

    expect((await listOf(client)).map(({ frontmatter }) => frontmatter.name)).toEqual(['monthly-invoices']);
    expect(client.getInstructions()).toContain('- double--hyphen: About double--hyphen');
    expect(client.getInstructions()).toContain(`- ${'x'.repeat(65)}: `);
  });

  it('are described in fewer words each when there are very many', async () => {
    const many = Array.from({ length: 80 }, (_, n) => skill(`skill-${n}`, { description: 'what it does in many words, '.repeat(9) }));
    const { server } = await serve(many);

    const listed = await listOf(await connect(server));

    expect(listed).toHaveLength(80);
    expect(listed.reduce((sum, { frontmatter }) => sum + String(frontmatter.name).length + String(frontmatter.description).length, 0)).toBeLessThan(8000);
    for (const { frontmatter } of listed) expect(frontmatter.description).toMatch(/^what it does in many words.*…$/);
  });

  it('are read again when one is added or changed, before the turn starts', async () => {
    const { server, runTool } = await serve([invoices]);
    const client = await connect(server);
    const reread: string[][] = [];
    client.setNotificationHandler(ResourceListChangedNotificationSchema, async () => {
      reread.push((await listOf(client)).map(({ frontmatter }) => String(frontmatter.name)));
    });
    await listOf(client);

    server.setHandler(moxxyToolsHandler([], { runTool }, [invoices, deploy], OPENCODE));
    expect(await server.announceTools()).toBe(true);
    await expect.poll(() => reread).toEqual([['monthly-invoices', 'deploy-staging']]);

    server.setHandler(moxxyToolsHandler([], { runTool }, [invoices, { ...deploy, body: 'Other steps.' }], OPENCODE));
    expect(await server.announceTools()).toBe(true);
    await expect.poll(() => reread).toHaveLength(2);

    server.setHandler(idleToolsHandler([], [invoices, { ...deploy, body: 'Other steps.' }], OPENCODE));
    expect(await server.announceTools()).toBe(true);
    expect(reread).toHaveLength(2);
  });

  it('say so when the agent does not read the new list in time', async () => {
    const { server, runTool } = await serve([invoices]);
    await listOf(await connect(server));

    server.setHandler(moxxyToolsHandler([], { runTool }, [deploy], OPENCODE));

    expect(await server.announceTools({ timeoutMs: 50 })).toBe(false);
  });

  it('are not offered this way to an agent that has the tool in its prompt', async () => {
    const server = await startMoxxyMcpServer({ handler: idleToolsHandler([], [invoices]) });
    servers.push(server);

    expect((await connect(server)).getServerCapabilities()?.extensions).toBeUndefined();
  });
});
