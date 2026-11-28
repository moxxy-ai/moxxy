import { removeDir } from '@moxxy/vitest-preset/fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { buildMcpAdminPluginWithApi, writeMcpConfig } from './index.js';

it('tests the saved Moxxy entry over stdio without attaching it, and identifies a missing entry', async () => {
  const home = await mkdtemp(join(tmpdir(), 'moxxy-mcp-probe-'));
  vi.stubEnv('MOXXY_HOME', home);
  try {
    const script = `
      import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
      import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
      const server = new McpServer({ name: 'editor', version: '1' });
      server.registerTool('session_manage', {}, async () => ({ content: [] }));
      await server.connect(new StdioServerTransport());
    `;
    await writeMcpConfig({ servers: [{ name: 'editor', kind: 'stdio', command: process.execPath, args: ['--input-type=module', '-e', script] }] });
    const { api } = buildMcpAdminPluginWithApi({ toolRegistry: null });
    expect(await api.testServer('editor')).toEqual({ source: 'moxxy', ok: true, toolCount: 1 });
    expect(await api.listServers()).toEqual([{ name: 'editor', enabled: true, connected: false }]);
    expect(await api.testServer('missing')).toMatchObject({ source: 'moxxy', ok: false });
  } finally {
    vi.unstubAllEnvs();
    await removeDir(home);
  }
});
