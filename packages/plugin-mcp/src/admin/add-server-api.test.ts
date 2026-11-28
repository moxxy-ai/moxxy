import { removeDir } from '@moxxy/vitest-preset/fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { buildMcpAdminPluginWithApi, readMcpConfig } from './index.js';
import type { AdminToolRegistryLike } from './types.js';

const script = `
  import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
  import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
  const server = new McpServer({ name: 'notes', version: '1' });
  server.registerTool('list_notes', {}, async () => ({ content: [] }));
  await server.connect(new StdioServerTransport());
`;

it('adds a server the person pasted: tests it, saves it with its tools, makes them callable, and refuses a taken name', async () => {
  const home = await mkdtemp(join(tmpdir(), 'moxxy-mcp-add-api-'));
  vi.stubEnv('MOXXY_HOME', home);
  // The session's tool registry is the host's; it only records what was registered here.
  const registered = new Set<string>();
  const registry: AdminToolRegistryLike = {
    has: (name) => registered.has(name),
    register: (tool) => void registered.add(tool.name),
    unregister: (name) => registered.delete(name),
  };
  const { api } = buildMcpAdminPluginWithApi({ toolRegistry: registry, userSkillsDir: join(home, 'skills') });
  const entry = { name: 'notes', kind: 'stdio' as const, command: process.execPath, args: ['--input-type=module', '-e', script] };
  try {
    expect(await api.addServer(entry)).toEqual({ name: 'notes', toolCount: 1 });
    expect((await readMcpConfig()).servers).toEqual([expect.objectContaining({ ...entry, cachedTools: [expect.objectContaining({ name: 'list_notes' })] })]);
    expect([...registered]).toEqual(['mcp__notes__list_notes']);
    expect(await api.listServers()).toEqual([{ name: 'notes', enabled: true, connected: true }]);

    await expect(api.addServer(entry)).rejects.toThrow(/already exists/);
  } finally {
    await api.detach('notes');
    vi.unstubAllEnvs();
    await removeDir(home);
  }
});
