import { expect, it } from 'vitest';
import { codexMcpStartup, codexThreadEntries, enabledCodexServers } from './codex-mcp-sources.js';

it('keeps the vendor spelling and hides only the servers moved to Moxxy, for the thread', () => {
  expect(codexThreadEntries(['Godot-AI', 'notes'], ['Godot-AI'])).toEqual({ 'Godot-AI': { enabled: false }, notes: { enabled: true } });
});

it('reads Codex’s own servers that are on, without Moxxy’s', () => {
  const config = { mcp_servers: { editor: {}, off: { enabled: false }, moxxy: {} } } as never;
  expect(enabledCodexServers(config)).toEqual(['editor']);
  expect(enabledCodexServers(undefined)).toEqual([]);
});

it('reads a server’s start as working, broken or not known yet', () => {
  expect(codexMcpStartup({ name: 'godot', status: 'ready' })).toEqual({ name: 'godot', status: 'working' });
  expect(codexMcpStartup({ name: 'godot', status: 'failed', failureReason: 'reauthenticationRequired' })).toEqual({ name: 'godot', status: 'broken' });
  expect(codexMcpStartup({ name: 'godot', status: 'starting' })).toEqual({ name: 'godot', status: 'unknown' });
  expect(codexMcpStartup({ status: 'ready' })).toBeUndefined();
});
