import { defineTool } from '@moxxy/sdk';
import { expect, it } from 'vitest';
import { z } from 'zod/v3';
import { claudeHiddenRules, claudeMcpServers, claudeOwnMcp, claudeServerRule, loadClaudeSpellings } from './claude-mcp-sources.js';
import { FakeClaude } from './fake-claude.testkit.js';

it("reads Claude's own servers that are on, with how they do, without Moxxy's", () => {
  expect(
    claudeMcpServers([
      { name: 'moxxy', status: 'connected' },
      { name: 'godot', status: 'connected' },
      { name: 'vault', status: 'needs-auth' },
      { name: 'notes', status: 'failed' },
      { name: 'slow', status: 'pending' },
      { name: 'off', status: 'disabled' },
    ]),
  ).toEqual([
    { name: 'godot', status: 'working' },
    { name: 'vault', status: 'broken' },
    { name: 'notes', status: 'broken' },
    { name: 'slow', status: 'unknown' },
  ]);
});

it('names every tool of a server as Claude names its tools', () => {
  expect(claudeServerRule('Godot AI')).toBe('mcp__Godot_AI');
  expect(claudeServerRule('godot-ai')).toBe('mcp__godot-ai');
});

it("asks Claude for its servers without a chat, and closes what it started", async () => {
  const claude = new FakeClaude(async function* () {});
  claude.ownMcpServers = ['godot', { name: 'vault', status: 'failed' }];

  expect(await claudeOwnMcp({ sdk: claude, cwd: '/work' })).toEqual([
    { name: 'godot', status: 'working' },
    { name: 'vault', status: 'broken' },
  ]);
  expect(claude.last.closed).toBe(true);
});

it('waits a moment for servers Claude is still starting, so one that fails shows as such', async () => {
  const claude = new FakeClaude(async function* () {});
  claude.ownMcpServers = [{ name: 'godot', status: 'pending' }];
  setTimeout(() => (claude.ownMcpServers = [{ name: 'godot', status: 'failed' }]), 50);

  expect(await claudeOwnMcp({ sdk: claude, cwd: '/work', settleMs: 2_000 })).toEqual([{ name: 'godot', status: 'broken' }]);
});

it('remembers how Claude spells its servers when the settings ask, for a chat started later', async () => {
  const claude = new FakeClaude(async function* () {});
  claude.ownMcpServers = ['Godot-AI'];
  await claudeOwnMcp({ sdk: claude, cwd: '/work' });

  const lent = [defineTool({ name: 'mcp__godot-ai__session_manage', description: '', inputSchema: z.object({}), handler: async () => 'ok' })];
  // Read back from disk, as a runner started after a restart does.
  expect(claudeHiddenRules(['godot-ai'], lent, await loadClaudeSpellings())).toEqual(['mcp__godot-ai', 'mcp__Godot-AI']);
});
