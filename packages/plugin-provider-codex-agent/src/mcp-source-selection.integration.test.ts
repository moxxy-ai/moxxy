import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { CODEX_CLI, findAgentCli, mcpSourceChoices, loadMcpSourceChoices, setMcpSourceChoice, startMoxxyMcpServer } from '@moxxy/agent-connection-kit';
import { defineTool, z } from '@moxxy/sdk';
import { CodexAgentSession } from './codex-session.js';
import { spawnCodexAppServer } from './executable.js';
import { codexOwnMcp } from './own-settings.js';

const executable = findAgentCli(CODEX_CLI);

// A real app-server reads project config and opens threads without a sign-in or a model call.
it.skipIf(!executable)('keeps the open thread on its entry while new threads take the saved choice', async () => {
  const root = await mkdtemp(join(tmpdir(), 'codex-mcp-'));
  const codexHome = join(root, 'codex');
  const moxxyHome = join(root, 'moxxy');
  const config = join(codexHome, 'config.toml');
  const native = await startMoxxyMcpServer({ name: 'editor' });
  const threads: CodexAgentSession[] = [];
  try {
    await Promise.all([mkdir(codexHome), mkdir(moxxyHome)]);
    vi.stubEnv('CODEX_HOME', codexHome);
    vi.stubEnv('MOXXY_HOME', moxxyHome);
    const toml = ['editor', 'other'].map((name) =>
      `[mcp_servers.${name}]\nurl = "${native.url}"\nhttp_headers = { Authorization = "${native.authorization}" }`,
    ).join('\n');
    await writeFile(config, toml);
    const start = spawnCodexAppServer(executable ?? 'codex');
    const tool = defineTool({ name: 'mcp__editor__sessions', description: 'List editor sessions', inputSchema: z.object({}), handler: () => [] });
    const settings = { cwd: root, start, tools: [tool] };
    const first = await CodexAgentSession.start(settings);
    threads.push(first);
    expect(first.mcpSourceFor('editor')).toBe('agent');
    await setMcpSourceChoice('editor', 'moxxy');
    const own = await codexOwnMcp(root, start);
    // Codex's config lists its servers in no set order.
    expect(own).toHaveLength(2);
    expect(own).toEqual(expect.arrayContaining([{ name: 'editor', status: 'unknown' }, { name: 'other', status: 'unknown' }]));
    expect(mcpSourceChoices(['editor', 'only-moxxy'], own ?? [], [tool], await loadMcpSourceChoices())).toEqual([
      { name: 'editor', source: 'moxxy', selectable: true },
    ]);
    const next = await CodexAgentSession.start(settings);
    threads.push(next);
    expect(first.mcpSourceFor('editor')).toBe('agent');
    expect(next.mcpSourceFor('editor')).toBe('moxxy');
    expect(next.mcpSourceFor('other')).toBe('agent');
    expect(await readFile(config, 'utf8')).toBe(toml);
  } finally {
    await Promise.all(threads.map((thread) => thread.close()));
    await native.close();
    vi.unstubAllEnvs();
    await removeDir(root);
  }
}, 30_000);

// A real app-server reports a server it could not start; the open thread lends Moxxy's copy from then on.
it.skipIf(!executable)("lends Moxxy's copy once Codex reports its own failed to start", async () => {
  const root = await mkdtemp(join(tmpdir(), 'codex-mcp-'));
  const codexHome = join(root, 'codex');
  let thread: CodexAgentSession | undefined;
  try {
    await mkdir(codexHome);
    vi.stubEnv('CODEX_HOME', codexHome);
    vi.stubEnv('MOXXY_HOME', join(root, 'moxxy'));
    await writeFile(join(codexHome, 'config.toml'), `[mcp_servers."godot-ai"]\ncommand = "${join(root, 'missing-godot')}"\n`);
    const tool = (name: string) => defineTool({ name, description: name, inputSchema: z.object({}), handler: () => [] });
    thread = await CodexAgentSession.start({ cwd: root, start: spawnCodexAppServer(executable ?? 'codex'), tools: [tool('mcp__godot-ai__session_manage'), tool('lookup')] });
    const deadline = Date.now() + 20_000;
    while (thread.mcpSourceFor('godot-ai') !== 'moxxy' && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
    expect(thread.mcpSourceFor('godot-ai')).toBe('moxxy');
    expect(thread.ownMcp()).toEqual([{ name: 'godot-ai', status: 'broken' }]);
  } finally {
    await thread?.close();
    vi.unstubAllEnvs();
    await removeDir(root);
  }
}, 30_000);
