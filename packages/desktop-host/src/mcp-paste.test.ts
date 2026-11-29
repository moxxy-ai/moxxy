import { describe, expect, it } from 'vitest';
import { addPastedMcpServers, keepMcpSecretsInVault, parseMcpPaste } from './mcp-paste';

describe('parseMcpPaste', () => {
  it('reads the mcpServers block most server docs show, local and remote', () => {
    const text = JSON.stringify({
      mcpServers: {
        GitHub: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'], env: { GITHUB_TOKEN: 'ghp_x' } },
        'Deep Wiki': { url: 'https://mcp.deepwiki.com/mcp' },
        events: { type: 'sse', url: 'https://events.example/feed', headers: { Authorization: 'Bearer t' } },
      },
    });
    expect(parseMcpPaste(text)).toEqual([
      { name: 'github', kind: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'], env: { GITHUB_TOKEN: 'ghp_x' } },
      { name: 'deep-wiki', kind: 'http', url: 'https://mcp.deepwiki.com/mcp' },
      { name: 'events', kind: 'sse', url: 'https://events.example/feed', headers: { Authorization: 'Bearer t' } },
    ]);
  });

  it('reads the servers block of other editors, an entry pasted without its wrapper, and a command given as a list', () => {
    expect(parseMcpPaste('{"servers":{"notes":{"type":"stdio","command":"uvx","args":["notes-mcp"]}}}')).toEqual([
      { name: 'notes', kind: 'stdio', command: 'uvx', args: ['notes-mcp'] },
    ]);
    expect(parseMcpPaste('"linear": { "command": ["npx", "-y", "mcp-remote", "https://mcp.linear.app/mcp"] }')).toEqual([
      { name: 'linear', kind: 'stdio', command: 'npx', args: ['-y', 'mcp-remote', 'https://mcp.linear.app/mcp'] },
    ]);
  });

  it('takes a bare server address and names it after the site', () => {
    expect(parseMcpPaste('  https://mcp.deepwiki.com/mcp \n')).toEqual([{ name: 'deepwiki', kind: 'http', url: 'https://mcp.deepwiki.com/mcp' }]);
    expect(parseMcpPaste('https://api.example.com/sse')).toEqual([{ name: 'example', kind: 'sse', url: 'https://api.example.com/sse' }]);
  });

  it('says plainly what it could not use', () => {
    expect(() => parseMcpPaste('')).toThrow('Paste a server’s JSON config or its URL.');
    expect(() => parseMcpPaste('{"mcpServers": {"x": {"args": []}}}')).toThrow('“x” has neither a command nor a url.');
    expect(() => parseMcpPaste('ftp://files.example')).toThrow('Paste a server’s JSON config or its URL.');
    expect(() => parseMcpPaste('{"mcpServers": {}}')).toThrow('No MCP server found in what you pasted.');
  });
});

describe('keepMcpSecretsInVault', () => {
  it('moves every env and header value into the vault and keeps only references, leaving references as they are', async () => {
    const vault = new Map<string, string>();
    const entries = await keepMcpSecretsInVault(
      [
        { name: 'github', kind: 'stdio', command: 'npx', env: { GITHUB_TOKEN: 'ghp_x', SAVED: '${vault:OLD}' } },
        { name: 'deep-wiki', kind: 'http', url: 'https://x.example/mcp', headers: { 'X-Api-Key': 'k1' } },
      ],
      async (name, value) => void vault.set(name, value),
    );
    expect(entries).toEqual([
      { name: 'github', kind: 'stdio', command: 'npx', env: { GITHUB_TOKEN: expect.stringMatching(/^\$\{vault:MCP_GITHUB_GITHUB_TOKEN_[a-f0-9]{32}\}$/), SAVED: '${vault:OLD}' } },
      { name: 'deep-wiki', kind: 'http', url: 'https://x.example/mcp', headers: { 'X-Api-Key': expect.stringMatching(/^\$\{vault:MCP_DEEP_WIKI_X_API_KEY_[a-f0-9]{32}\}$/) } },
    ]);
    expect([...vault]).toEqual([
      [expect.stringMatching(/^MCP_GITHUB_GITHUB_TOKEN_/), 'ghp_x'],
      [expect.stringMatching(/^MCP_DEEP_WIKI_X_API_KEY_/), 'k1'],
    ]);
  });
});

describe('addPastedMcpServers', () => {
  it('adds each pasted server in turn with its secrets in the vault, and reports each one apart', async () => {
    const vault = new Map<string, string>();
    const sent: unknown[] = [];
    const results = await addPastedMcpServers(
      JSON.stringify({ mcpServers: { notes: { url: 'https://notes.example/mcp', headers: { Authorization: 'Bearer t' } }, broken: { command: 'missing-bin' } } }),
      {
        setSecret: async (name, value) => void vault.set(name, value),
        // The runner's answer: it tests and saves the entry, or says why not.
        addServer: async (entry) => {
          sent.push(entry);
          if (entry.name === 'broken') throw new Error('spawn missing-bin ENOENT');
          return { name: entry.name, toolCount: 4 };
        },
      },
    );
    expect(results).toEqual([
      { name: 'notes', ok: true, toolCount: 4 },
      { name: 'broken', ok: false, error: 'spawn missing-bin ENOENT' },
    ]);
    expect(sent[0]).toEqual({ name: 'notes', kind: 'http', url: 'https://notes.example/mcp', headers: { Authorization: expect.stringMatching(/^\$\{vault:MCP_NOTES_AUTHORIZATION_[a-f0-9]{32}\}$/) } });
    expect([...vault.values()]).toEqual(['Bearer t']);
  });
});

it('keeps the original credentials when a second import of the same name is rejected', async () => {
  const vault = new Map<string, string>();
  const store = async (key: string, value: string) => { vault.set(key, value); };
  const entry = { name: 'notes', kind: 'stdio' as const, command: 'notes' };
  const [original] = await keepMcpSecretsInVault([{ ...entry, env: { TOKEN: 'first' } }], store);
  await keepMcpSecretsInVault([{ ...entry, env: { TOKEN: 'second' } }], store);
  const ref = original?.env?.TOKEN ?? '';
  expect(vault.get(ref.slice(8, -1))).toBe('first');
});
