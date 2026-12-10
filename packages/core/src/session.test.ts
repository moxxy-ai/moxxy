import { mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { canSymlink } from '@moxxy/vitest-preset/platform';
import {
  asSessionId,
  asSkillId,
  asToolCallId,
  defineMode,
  definePlugin,
  defineProvider,
  defineTool,
  z,
} from '@moxxy/sdk';
import { Session } from './session.js';
import {
  getRetainedChild,
  registerRetainedChild,
  releaseRetainedChild,
  type RetainedChildSession,
} from './subagents/registry.js';
import { removeDir } from '@moxxy/vitest-preset/fs';

describe('Session', () => {
  it('boots with sensible defaults', () => {
    const s = new Session({ cwd: '/tmp', silent: true });
    expect(s.id).toMatch(/^[0-9A-Z]+$/);
    expect(s.cwd).toBe('/tmp');
    expect(s.log.length).toBe(0);
    expect(s.signal.aborted).toBe(false);
  });

  it('abort flips signal', () => {
    const s = new Session({ cwd: '/tmp', silent: true });
    s.abort('test');
    expect(s.signal.aborted).toBe(true);
  });

  it('startTurn returns a fresh turn id', () => {
    const s = new Session({ cwd: '/tmp', silent: true });
    const t1 = s.startTurn().turnId;
    const t2 = s.startTurn().turnId;
    expect(t1).not.toBe(t2);
  });

  it('exposes an immutable appContext snapshot', () => {
    const s = new Session({ cwd: '/tmp', silent: true });
    const ctx = s.appContext();
    expect(ctx.sessionId).toBe(s.id);
    expect(ctx.cwd).toBe('/tmp');
    expect(ctx.log.length).toBe(0);
  });

  it('fans appended events out to plugin onEvent hooks', async () => {
    const s = new Session({ cwd: '/tmp', silent: true });
    const onEvent = vi.fn();
    s.pluginHost.registerStatic(
      definePlugin({
        name: 'observer',
        version: '0.0.0',
        hooks: { onEvent },
      }),
    );
    await s.log.append({
      type: 'user_prompt',
      sessionId: s.id,
      turnId: s.startTurn().turnId,
      source: 'user',
      text: 'hi',
    });
    expect(onEvent).toHaveBeenCalledTimes(1);
    const arg = onEvent.mock.calls[0]![0] as { type: string; text?: string };
    expect(arg.type).toBe('user_prompt');
    expect(arg.text).toBe('hi');
  });

  it('close() fires plugin onShutdown hooks and aborts the session', async () => {
    const s = new Session({ cwd: '/tmp', silent: true });
    const onShutdown = vi.fn();
    s.pluginHost.registerStatic(
      definePlugin({ name: 'p', version: '0.0.0', hooks: { onShutdown } }),
    );
    await s.close();
    expect(onShutdown).toHaveBeenCalledTimes(1);
    expect(s.signal.aborted).toBe(true);
  });

  it('close() still runs plugin onShutdown when surface teardown rejects', async () => {
    const s = new Session({ cwd: '/tmp', silent: true });
    const onShutdown = vi.fn();
    s.pluginHost.registerStatic(
      definePlugin({ name: 'p', version: '0.0.0', hooks: { onShutdown } }),
    );
    // A flaky native surface (PTY/browser) throwing during teardown must not
    // pre-empt the plugin shutdown hooks — those are how plugins flush state.
    vi.spyOn(s.surfaces, 'closeAll').mockRejectedValue(new Error('PTY teardown blew up'));

    await expect(s.close()).resolves.toBeUndefined();
    expect(onShutdown).toHaveBeenCalledTimes(1);
    expect(s.signal.aborted).toBe(true);
  });

  it('appContext env is a frozen, stable snapshot (reused across calls)', () => {
    const s = new Session({ cwd: '/tmp', silent: true });
    const a = s.appContext();
    const b = s.appContext();
    // Memoized: the same frozen object is handed out, not a fresh clone each call.
    expect(a.env).toBe(b.env);
    expect(Object.isFrozen(a.env)).toBe(true);
  });

  it('close() is idempotent', async () => {
    const s = new Session({ cwd: '/tmp', silent: true });
    const onShutdown = vi.fn();
    s.pluginHost.registerStatic(
      definePlugin({ name: 'p', version: '0.0.0', hooks: { onShutdown } }),
    );
    await s.close();
    await s.close();
    expect(onShutdown).toHaveBeenCalledTimes(1);
  });

  it('close() clears only THIS session\'s retained children, not another live session\'s', async () => {
    const a = new Session({ cwd: '/tmp', silent: true });
    const b = new Session({ cwd: '/tmp', silent: true });
    const childId = asSessionId('retained-scope-test');
    // A workflow awaitInput pause on session A registers a retained child whose
    // parentSession is A. Closing a DIFFERENT session (B) must NOT wipe it —
    // otherwise B's close breaks A's pending continue().
    registerRetainedChild({
      childSessionId: childId,
      parentSession: a,
    } as unknown as RetainedChildSession);
    expect(getRetainedChild(childId)).toBeDefined();
    try {
      await b.close();
      // Survives B's close — it belongs to A.
      expect(getRetainedChild(childId)).toBeDefined();
      // A's own close reclaims it.
      await a.close();
      expect(getRetainedChild(childId)).toBeUndefined();
    } finally {
      releaseRetainedChild(childId);
    }
  });

  it('getInfo returns a serializable snapshot of the registries', () => {
    const s = new Session({ cwd: '/tmp', silent: true });
    const info = s.getInfo();
    expect(info.sessionId).toBe(s.id);
    expect(info.cwd).toBe('/tmp');
    // Bare session: nothing active yet, all lists empty, no transcriber.
    expect(info.activeProvider).toBeNull();
    expect(info.activeMode).toBeNull();
    expect(info.activeModeBadge).toBeNull();
    expect(info.providers).toEqual([]);
    expect(info.modes).toEqual([]);
    expect(info.tools).toEqual([]);
    expect(info.commands).toEqual([]);
    expect(info.readyProviders).toEqual([]);
    expect(info.hasTranscriber).toBe(false);
    // The snapshot must survive a JSON round-trip (it crosses the wire).
    expect(JSON.parse(JSON.stringify(info))).toEqual(info);
  });

  it('getInfo reports the active provider instance catalog after runtime preparation', () => {
    const declared = [{
      id: 'fallback',
      contextWindow: 8_192,
      supportsTools: true,
      supportsStreaming: true,
    }];
    const prepared = [{
      id: 'bielik',
      contextWindow: 4_096,
      supportsTools: true,
      supportsStreaming: true,
    }];
    const s = new Session({ cwd: '/tmp', silent: true });
    s.providers.register(defineProvider({
      name: 'local',
      models: declared,
      createClient: () => ({
        name: 'local',
        models: prepared,
        stream: async function* () {},
        countTokens: async () => 0,
      }),
    }));
    s.providers.setActive('local');

    expect(s.getInfo().providers[0]?.models).toEqual(prepared);
  });

  it('reads the models of every connected provider that lists them at runtime, and tells the clients', async () => {
    const listed = [{ id: 'vendor/listed', contextWindow: 64_000, supportsTools: true, supportsStreaming: true }];
    const reads: string[] = [];
    const live = (name: string) =>
      defineProvider({
        name,
        models: [],
        supportsLiveModelDiscovery: true,
        discoverModels: async () => {
          reads.push(name);
          return listed;
        },
        createClient: () => ({ name, models: [], stream: async function* () {}, countTokens: async () => 0 }),
      });
    const s = new Session({ cwd: '/tmp', silent: true });
    s.providers.register(live('connected'));
    s.providers.register(live('no-key'));
    s.readyProviders = new Set(['connected']);
    const told: number[] = [];
    s.onInfoChanged((info) => told.push(info.providers.find((p) => p.name === 'connected')?.models.length ?? 0));

    await s.refreshProviderModels();

    expect(reads).toEqual(['connected']);
    expect(s.getInfo().providers.find((p) => p.name === 'connected')?.models).toEqual(listed);
    expect(s.getInfo().providers.find((p) => p.name === 'no-key')?.models).toEqual([]);
    expect(told).toEqual([1]);

    // Asked again with nothing new: no read, no message to the clients.
    await s.refreshProviderModels();
    expect(reads).toEqual(['connected']);
    expect(told).toEqual([1]);
  });

  it("getInfo names an agent connection's agent, so every surface can say what it is doing", () => {
    const s = new Session({ cwd: '/tmp', silent: true });
    const client = (name: string) => () => ({ name, models: [], stream: async function* () {}, countTokens: async () => 0 });
    s.providers.register(defineProvider({ name: 'codex-agent', agentName: 'Codex', models: [], createClient: client('codex-agent') }));
    s.providers.register(defineProvider({ name: 'anthropic', models: [], createClient: client('anthropic') }));

    const [agent, api] = s.getInfo().providers;
    expect(agent?.agentName).toBe('Codex');
    expect(api && 'agentName' in api).toBe(false);
  });

  it('getInfo surfaces the active mode badge (and null for unbadged modes)', () => {
    const s = new Session({ cwd: '/tmp', silent: true });
    // First registration auto-activates — a badged mode lights up the snapshot
    // so channels can render a persistent indicator (e.g. goal mode).
    s.modes.register(
      defineMode({
        name: 'goal',
        badge: { label: 'GOAL', tone: 'attention' },
        run: async function* () {},
      }),
    );
    expect(s.getInfo().activeModeBadge).toEqual({ label: 'GOAL', tone: 'attention' });

    // Switching to a mode with no badge clears it back to null.
    s.modes.register(defineMode({ name: 'plain', run: async function* () {} }));
    s.modes.setActive('plain');
    expect(s.getInfo().activeMode).toBe('plain');
    expect(s.getInfo().activeModeBadge).toBeNull();
  });

  it('getInfo carries a serializable managed-policy indicator', () => {
    const s = new Session({
      cwd: '/tmp',
      silent: true,
      governance: { managed: true, label: 'corp-baseline', stale: true },
    });
    expect(s.getInfo().governance).toEqual({
      managed: true,
      label: 'corp-baseline',
      stale: true,
    });
    expect(JSON.parse(JSON.stringify(s.getInfo())).governance).toEqual(s.getInfo().governance);
  });

  it('exposes runTurn as a method (SessionLike conformance)', () => {
    const s = new Session({ cwd: '/tmp', silent: true });
    expect(typeof s.runTurn).toBe('function');
    expect(typeof s.getInfo).toBe('function');
  });

  it('resolver.policyCheck probes policy without falling through to the prompt resolver', async () => {
    const s = new Session({ cwd: '/tmp', silent: true });
    let prompted = 0;
    s.setPermissionResolver({
      name: 'counting-prompt',
      check: async () => {
        prompted += 1;
        return { mode: 'allow', reason: 'prompt said yes' };
      },
    });
    await s.permissions.addDeny({ name: 'Bash', reason: 'no shell' });

    const permCtx = { sessionId: String(s.id) };
    // A matching deny rule decides — prompt-free.
    const deny = await s.resolver.policyCheck?.(
      { callId: asToolCallId('c1'), name: 'Bash', input: {} },
      permCtx,
    );
    expect(deny).toEqual({ mode: 'deny', reason: 'no shell' });
    // No matching rule → null (the caller supplies its own fallback); the
    // wrapped prompt resolver is NEVER consulted by policyCheck.
    const undecided = await s.resolver.policyCheck?.(
      { callId: asToolCallId('c2'), name: 'Other', input: {} },
      permCtx,
    );
    expect(undecided).toBeNull();
    expect(prompted).toBe(0);
    // check() keeps its existing behavior: policy first, then fall through.
    const viaCheck = await s.resolver.check(
      { callId: asToolCallId('c3'), name: 'Other', input: {} },
      permCtx,
    );
    expect(viaCheck.mode).toBe('allow');
    expect(prompted).toBe(1);
  });

  it.skipIf(!canSymlink)('auto-allows scoped reads only for real paths inside the workspace', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'moxxy-workspace-'));
    const outside = await mkdtemp(join(tmpdir(), 'moxxy-outside-'));
    const insideFile = join(workspace, 'inside.txt');
    const outsideFile = join(outside, 'outside.txt');
    const linkedOutsideFile = join(workspace, 'linked-outside.txt');
    await writeFile(insideFile, 'inside');
    await writeFile(outsideFile, 'outside');
    await symlink(outsideFile, linkedOutsideFile);

    const prompted = vi.fn(async () => ({ mode: 'allow' as const }));
    const s = new Session({ cwd: workspace, silent: true });
    s.tools.register(
      defineTool({
        name: 'ScopedRead',
        description: 'test read',
        inputSchema: z.object({ file_path: z.string() }),
        permission: {
          action: 'allow',
          workspace: { pathInputs: [{ key: 'file_path' }] },
        },
        handler: () => 'ok',
      }),
    );
    s.setPermissionResolver({ name: 'prompt', check: prompted });
    const ctx = { sessionId: String(s.id) };

    try {
      const inside = await s.resolver.check(
        { callId: asToolCallId('inside'), name: 'ScopedRead', input: { file_path: insideFile } },
        ctx,
      );
      expect(inside).toEqual({ mode: 'allow', reason: 'tool-declared allow' });
      expect(prompted).not.toHaveBeenCalled();

      await s.resolver.check(
        { callId: asToolCallId('outside'), name: 'ScopedRead', input: { file_path: outsideFile } },
        ctx,
      );
      await s.resolver.check(
        {
          callId: asToolCallId('symlink'),
          name: 'ScopedRead',
          input: { file_path: linkedOutsideFile },
        },
        ctx,
      );
      expect(prompted).toHaveBeenCalledTimes(2);

      s.permissions.setImmutableRules({
        allow: [],
        deny: [{ name: 'ScopedRead', reason: 'managed deny wins' }],
      });
      const denied = await s.resolver.check(
        { callId: asToolCallId('denied'), name: 'ScopedRead', input: { file_path: insideFile } },
        ctx,
      );
      expect(denied).toEqual({ mode: 'deny', reason: 'managed deny wins' });
      expect(prompted).toHaveBeenCalledTimes(2);
    } finally {
      await s.close();
      await removeDir(workspace);
      await removeDir(outside);
    }
  });

  it('resolver passes non-check members (e.g. abortAll) through to the underlying resolver with correct `this`', () => {
    const s = new Session({ cwd: '/tmp', silent: true });
    const abortAll = vi.fn();
    // A resolver carrying an extra member that reads private-ish state via
    // `this` — the Proxy must forward both the call and the receiver binding.
    const inner = {
      name: 'channel-resolver',
      _closedReason: 'shutting down',
      check: async () => ({ mode: 'allow' as const }),
      abortAll,
      reasonViaThis(): string {
        return this._closedReason;
      },
    };
    s.setPermissionResolver(inner as never);

    const wrapped = s.resolver as unknown as {
      abortAll: (reason?: string) => void;
      reasonViaThis: () => string;
    };
    wrapped.abortAll('bye');
    expect(abortAll).toHaveBeenCalledWith('bye');
    // `this` is bound through the proxy so a method reading sibling state works.
    expect(wrapped.reasonViaThis()).toBe('shutting down');
  });
});

describe('Session info for the chat @ menu', () => {
  it('tells clients how each skill is shown and mentioned', () => {
    const s = new Session({ cwd: '/tmp', silent: true });
    s.skills.register({
      id: asSkillId('plugin/computer-control'),
      path: '/skills/computer-control.md',
      scope: 'plugin',
      frontmatter: { name: 'computer-control', description: 'Operate desktop apps', label: 'Computer Use', aliases: ['computer_use'] },
      body: '',
    });

    expect(s.getInfo().skills).toEqual([
      { id: 'plugin/computer-control', name: 'computer-control', description: 'Operate desktop apps', label: 'Computer Use', aliases: ['computer_use'] },
    ]);
  });
});

describe('Session info for the model panel', () => {
  it('reports how deeply the model thinks, telling "on at the provider\'s default" from off', () => {
    const s = new Session({ cwd: '/tmp', silent: true });
    expect(s.getInfo().reasoningEffort).toBeNull();

    s.reasoning = true;
    expect(s.getInfo().reasoningEffort).toBe('default');

    s.reasoning = {};
    expect(s.getInfo().reasoningEffort).toBe('default');

    s.reasoning = { effort: 'high' };
    expect(s.getInfo().reasoningEffort).toBe('high');

    s.reasoning = false;
    expect(s.getInfo().reasoningEffort).toBeNull();
  });
});
