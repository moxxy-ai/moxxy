import { describe, expect, it, vi } from 'vitest';
import { asToolCallId, autoApproveFromEvents, autoApproveSwitch, defineMode, definePlugin, type MoxxyEvent, type ProviderDef } from '@moxxy/sdk';
import { withPermissionScope } from './permissions/scope.js';
import { collectTurn } from './run-turn.js';
import { Session } from './session.js';

const call = (name = 'Bash') => ({ callId: asToolCallId(`c-${name}`), name, input: {} });

function promptingSession() {
  const s = new Session({ cwd: '/tmp', silent: true });
  const prompted = vi.fn(async () => ({ mode: 'deny' as const, reason: 'user said no' }));
  s.setPermissionResolver({ name: 'prompt', check: prompted });
  return { s, prompted, ctx: { sessionId: String(s.id) } };
}

describe('conversation auto-approve', () => {
  it('is off until switched on, then tool calls run without asking', async () => {
    const { s, prompted, ctx } = promptingSession();
    expect(s.getInfo().autoApprove).toBe(false);

    await s.setAutoApprove(true);

    expect(s.getInfo().autoApprove).toBe(true);
    expect((await s.resolver.check(call(), ctx)).mode).toBe('allow');
    expect(prompted).not.toHaveBeenCalled();
  });

  it('records the switch in the conversation log, so every client of the conversation sees it', async () => {
    const { s } = promptingSession();
    const seen: MoxxyEvent[] = [];
    s.log.subscribe((e) => {
      seen.push(e);
    });

    await s.setAutoApprove(true);
    await s.setAutoApprove(false);

    expect(seen.map(autoApproveSwitch)).toEqual([true, false]);
  });

  it('still asks the person about a call that must be answered by them, while standing rules decide first', async () => {
    const { s, prompted, ctx } = promptingSession();
    await s.setAutoApprove(true);

    expect((await s.resolver.check(call(), { ...ctx, askPerson: true })).mode).toBe('deny');
    expect(prompted).toHaveBeenCalledOnce();

    await s.permissions.addAllow({ name: 'Read' });
    expect((await s.resolver.check(call('Read'), { ...ctx, askPerson: true })).mode).toBe('allow');
    expect(prompted).toHaveBeenCalledOnce();
  });

  it('switching it off brings the prompts back', async () => {
    const { s, prompted, ctx } = promptingSession();
    await s.setAutoApprove(true);
    await s.setAutoApprove(false);

    expect((await s.resolver.check(call(), ctx)).mode).toBe('deny');
    expect(prompted).toHaveBeenCalledOnce();
  });

  it('marks its approvals as decided now, and an allow rule from the policy as standing', async () => {
    const { s, ctx } = promptingSession();
    await s.permissions.addAllow({ name: 'computer_run' });
    await s.setAutoApprove(true);

    expect((await s.resolver.check(call('Bash'), ctx)).decidedNow).toBe(true);
    const standing = await s.resolver.check(call('computer_run'), ctx);
    expect(standing.mode).toBe('allow');
    expect(standing.decidedNow).toBeUndefined();
  });

  it('a deny rule from the permission policy still wins', async () => {
    const { s, ctx } = promptingSession();
    await s.permissions.addDeny({ name: 'Bash', reason: 'no shell' });
    await s.setAutoApprove(true);

    expect(await s.resolver.check(call('Bash'), ctx)).toEqual({ mode: 'deny', reason: 'no shell' });
  });

  it('a scoped resolver (a subagent or goal run) keeps deciding its own calls', async () => {
    const { s, ctx } = promptingSession();
    await s.setAutoApprove(true);
    const scoped = vi.fn(async () => ({ mode: 'deny' as const, reason: 'scope says no' }));

    const decision = await withPermissionScope({ name: 'scope', check: scoped }, () => s.resolver.check(call(), ctx));

    expect(decision.mode).toBe('deny');
    expect(scoped).toHaveBeenCalledOnce();
  });

  it('a new conversation starts with it off', async () => {
    const { s } = promptingSession();
    await s.setAutoApprove(true);

    await s.reset();

    expect(s.getInfo().autoApprove).toBe(false);
  });

  it('does not record a switch that changes nothing', async () => {
    const { s } = promptingSession();
    await s.setAutoApprove(true);
    await s.setAutoApprove(true);
    expect(s.log.length).toBe(1);
  });
});

describe("an agent connection's own setting", () => {
  /** A connection whose agent, set up by the person, answers `own` for the folder. */
  function agentSession(own: (cwd: string) => Promise<boolean | undefined>) {
    const s = new Session({ cwd: '/tmp/project', silent: true });
    const asked: string[] = [];
    const def: ProviderDef = {
      name: 'claude-agent',
      models: [],
      createClient: () => ({}) as never,
      ownAutoApprove: async ({ cwd }) => {
        asked.push(cwd);
        return own(cwd);
      },
    };
    s.providers.register(def);
    s.providers.register({ name: 'anthropic', models: [], createClient: () => ({}) as never });
    return { s, asked };
  }

  it('is the conversation auto-approve from the first moment: read as the connection becomes active', async () => {
    const { s, asked } = agentSession(async () => true);

    s.providers.setActive('claude-agent');

    await vi.waitFor(() => expect(s.getInfo().autoApprove).toBe(true));
    expect(asked).toEqual(['/tmp/project']);
    const [recorded] = s.log.slice();
    expect(recorded).toMatchObject({ source: 'system', payload: { enabled: true } });
  });

  /** `/new` keeps the person's switch, never the agent's: the new conversation may run on another connection. */
  it("is told apart from the person's switch", async () => {
    const { s } = agentSession(async () => true);
    expect(s.getInfo().autoApproveFromAgent).toBe(false);
    s.providers.setActive('claude-agent');
    await vi.waitFor(() => expect(s.getInfo()).toMatchObject({ autoApprove: true, autoApproveFromAgent: true }));

    await s.setAutoApprove(true);

    expect(s.getInfo()).toMatchObject({ autoApprove: true, autoApproveFromAgent: false });
  });

  it("never overrides a switch the conversation already recorded, even one the person made while it was read", async () => {
    let answer: (own: boolean) => void = () => undefined;
    const { s } = agentSession(() => new Promise((resolve) => (answer = resolve)));
    s.providers.setActive('claude-agent');

    await s.setAutoApprove(true);
    await s.setAutoApprove(false);
    answer(true);

    await vi.waitFor(() => expect(s.log.length).toBe(2));
    await new Promise((resolve) => setImmediate(resolve));
    expect(s.getInfo().autoApprove).toBe(false);
    expect(s.log.length).toBe(2);
  });

  /** Switched off before the agent's setting was read: the switch already said off, the choice was still made. */
  it('does not override an off the person chose while it was still off', async () => {
    let answer: (own: boolean) => void = () => undefined;
    const { s } = agentSession(() => new Promise((resolve) => (answer = resolve)));
    s.providers.setActive('claude-agent');

    await s.setAutoApprove(false);
    answer(true);
    await new Promise((resolve) => setImmediate(resolve));

    expect(s.getInfo().autoApprove).toBe(false);
  });

  it('reads it again for a new conversation, and records nothing when the agent asks anyway', async () => {
    let own = false;
    const { s, asked } = agentSession(async () => own);
    s.providers.setActive('claude-agent');
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    expect(s.log.length).toBe(0);

    own = true;
    await s.reset();

    await vi.waitFor(() => expect(s.getInfo().autoApprove).toBe(true));
  });

  /** Two agent connections, each answering its own setting, and one connection without any. */
  function twoAgents(own: Record<string, boolean | undefined>) {
    const s = new Session({ cwd: '/tmp/project', silent: true });
    for (const name of Object.keys(own)) {
      s.providers.register({ name, models: [], createClient: () => ({}) as never, ownAutoApprove: async () => own[name] });
    }
    s.providers.register({ name: 'anthropic', models: [], createClient: () => ({}) as never });
    return s;
  }

  it("takes up each agent's own setting as the conversation goes from one to another, while the person never chose", async () => {
    const s = twoAgents({ 'claude-agent': false, 'codex-agent': true });
    s.providers.setActive('claude-agent');
    s.providers.setActive('codex-agent');
    await vi.waitFor(() => expect(s.getInfo().autoApprove).toBe(true));

    s.providers.setActive('claude-agent');
    await vi.waitFor(() => expect(s.getInfo().autoApprove).toBe(false));

    s.providers.setActive('codex-agent');
    await vi.waitFor(() => expect(s.getInfo().autoApprove).toBe(true));
    s.providers.setActive('anthropic');
    await vi.waitFor(() => expect(s.getInfo().autoApprove).toBe(false));
  });

  it("does not keep another agent's setting on an agent whose own settings say nothing", async () => {
    const s = twoAgents({ 'claude-agent': undefined, 'codex-agent': true });
    s.providers.setActive('codex-agent');
    await vi.waitFor(() => expect(s.getInfo().autoApprove).toBe(true));

    s.providers.setActive('claude-agent');
    await vi.waitFor(() => expect(s.getInfo().autoApprove).toBe(false));
  });

  it("keeps the person's choice on every connection the conversation goes to, both ways", async () => {
    const s = twoAgents({ 'claude-agent': false, 'codex-agent': true });
    s.providers.setActive('claude-agent');
    await s.setAutoApprove(true);

    s.providers.setActive('codex-agent');
    s.providers.setActive('claude-agent');
    await new Promise((resolve) => setImmediate(resolve));
    expect(s.getInfo().autoApprove).toBe(true);

    s.providers.setActive('codex-agent');
    await s.setAutoApprove(false);
    s.providers.setActive('claude-agent');
    await new Promise((resolve) => setImmediate(resolve));
    expect(s.getInfo().autoApprove).toBe(false);
  });

  it('is not read for a connection without one, nor kept when the person switched connection meanwhile', async () => {
    let answer: (own: boolean) => void = () => undefined;
    const { s } = agentSession(() => new Promise((resolve) => (answer = resolve)));

    s.providers.setActive('claude-agent');
    s.providers.setActive('anthropic');
    answer(true);
    await new Promise((resolve) => setImmediate(resolve));

    expect(s.getInfo().autoApprove).toBe(false);
  });

  /** A chat on an agent whose settings take a moment to read; `worked` says what the switch said as the agent began. */
  function chatWithSlowAgent() {
    let answer: (own: boolean) => void = () => undefined;
    const { s } = agentSession(() => new Promise((resolve) => (answer = resolve)));
    const worked: boolean[] = [];
    s.pluginHost.registerStatic(
      definePlugin({
        name: 'one-step',
        version: '0.0.0',
        modes: [defineMode({ name: 'one-step', run: async function* (ctx) { worked.push(autoApproveFromEvents(ctx.log.slice())); } })],
      }),
    );
    s.modes.setActive('one-step');
    s.providers.setActive('claude-agent');
    return { s, worked, answer: (own: boolean) => answer(own) };
  }

  it('is on the switch before the agent begins, also for a message sent while it is still being read', async () => {
    const { s, worked, answer } = chatWithSlowAgent();

    const turn = collectTurn(s, 'hello', { model: 'claude' });
    await vi.waitFor(() => expect(s.log.slice().map((e) => e.type)).toContain('user_prompt'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(worked).toEqual([]);
    answer(true);
    await turn;

    expect(worked).toEqual([true]);
  });

  it('holds no message the person stops while it is being read', async () => {
    const { s, worked } = chatWithSlowAgent();
    const stop = new AbortController();

    const turn = collectTurn(s, 'hello', { model: 'claude', signal: stop.signal });
    await vi.waitFor(() => expect(s.log.slice().map((e) => e.type)).toContain('user_prompt'));
    stop.abort();
    await turn;

    expect(worked).toEqual([false]);
  });
});
