import { afterEach, describe, expect, it } from 'vitest';
import type { ModeContext, MoxxyEvent, ProviderDef } from '@moxxy/sdk';
import { defineMode, definePlugin, defineProvider, GOAL_MODE_PLUGIN_ID, isTurnSettled, workingScreenshotFates } from '@moxxy/sdk';
import { Session } from './session.js';
import { collectTurn } from './run-turn.js';

type Ending = 'end_turn' | 'error_event' | 'throw' | 'abort' | 'none' | 'goal_completed' | 'goal_abandoned';

function noopProvider(): ProviderDef {
  const models = [{ id: 'noop-1' }];
  return defineProvider({
    name: 'noop',
    models,
    createClient: () => ({ name: 'noop', models, stream: async function* () {}, countTokens: async () => 0 }),
  });
}

/** A session whose mode takes `shots` working screenshots, then ends the way `ending` says. */
function sessionWith(shots: number, ending: Ending, controller?: AbortController, modeName = 'default'): Session {
  const mode = defineMode({
    name: modeName,
    run: async function* (ctx: ModeContext): AsyncIterable<MoxxyEvent> {
      const base = { sessionId: ctx.sessionId, turnId: ctx.turnId } as const;
      for (let i = 0; i < shots; i += 1) {
        await ctx.emit({ ...base, type: 'tool_call_requested', source: 'model', callId: `c${i}`, name: 'computer_click', input: {} } as never);
        await ctx.emit({
          ...base,
          type: 'tool_result',
          source: 'tool',
          callId: `c${i}`,
          ok: true,
          output: { mediaType: 'image/jpeg', base64: 'AAAA', forModel: `step ${i}`, retention: 'working' },
        } as never);
      }
      if (ending === 'abort') controller?.abort();
      if (ending === 'throw') throw new Error('the mode failed');
      if (ending === 'error_event') {
        await ctx.emit({ ...base, type: 'error', source: 'system', kind: 'provider_failed', message: 'down' } as never);
        return;
      }
      if (ending === 'goal_completed' || ending === 'goal_abandoned') {
        await ctx.emit({ ...base, type: 'plugin_event', source: 'plugin', pluginId: GOAL_MODE_PLUGIN_ID, subtype: ending, payload: {} });
        await ctx.emit({ ...base, type: 'assistant_message', source: 'system', content: 'Goal status', stopReason: 'end_turn' });
      } else if (ending === 'end_turn' || ending === 'abort') {
        await ctx.emit({ ...base, type: 'assistant_message', source: 'model', content: '11', stopReason: 'end_turn' } as never);
      }
    },
  });
  const session = new Session({ cwd: '/tmp', silent: true });
  session.pluginHost.registerStatic(definePlugin({ name: 'shooter-plugin', version: '0.0.0', providers: [noopProvider()], modes: [mode] }));
  session.providers.setActive('noop');
  session.modes.setActive(modeName);
  return session;
}

async function run(session: Session, controller?: AbortController): Promise<void> {
  await collectTurn(session, 'add 4 and 7', controller ? { signal: controller.signal } : {}).catch(() => undefined);
}

const settledCount = (session: Session) => session.log.slice().filter(isTurnSettled).length;

describe('runTurn — working screenshots', () => {
  afterEach(() => {
    delete process.env['MOXXY_WORKING_SCREENSHOTS'];
  });

  it('records that a turn finished, so its working screenshots settle', async () => {
    const session = sessionWith(3, 'end_turn');
    await run(session);
    const events = session.log.slice();
    const last = events.at(-1)!;
    expect(isTurnSettled(last)).toBe(true);
    expect(last.turnId).toBe(events.find((e) => e.type === 'user_prompt')?.turnId);
    expect(workingScreenshotFates(events).closed.size).toBe(2);
    expect(workingScreenshotFates(events).kept.size).toBe(1);
  });

  it('records nothing for a turn that took no working screenshot', async () => {
    const session = sessionWith(0, 'end_turn');
    await run(session);
    expect(settledCount(session)).toBe(0);
  });

  it.each(['plan', 'research', 'third-party'])('keeps screenshots open in %s mode', async (modeName) => {
    const session = sessionWith(2, 'end_turn', undefined, modeName);
    await collectTurn(session, 'inspect two screens');
    const fates = workingScreenshotFates(session.log.slice());
    expect(fates.closed.size).toBe(0);
    expect(fates.kept.size).toBe(0);
  });

  it.each<Ending>(['end_turn', 'goal_abandoned'])('keeps screenshots open when a goal ends with %s', async (ending) => {
    const session = sessionWith(2, ending, undefined, 'goal');
    await collectTurn(session, 'inspect two screens');
    expect(workingScreenshotFates(session.log.slice()).closed.size).toBe(0);
  });

  it('keeps only the last screenshot when the goal is met', async () => {
    const session = sessionWith(2, 'goal_completed', undefined, 'goal');
    await collectTurn(session, 'inspect two screens');
    const fates = workingScreenshotFates(session.log.slice());
    expect(fates.closed.size).toBe(1);
    expect(fates.kept.size).toBe(1);
  });

  it.each<Ending>(['throw', 'error_event', 'abort', 'none'])('keeps the screenshots open when the turn ends by %s', async (ending) => {
    const controller = new AbortController();
    const session = sessionWith(2, ending, controller);
    await run(session, controller);
    expect(settledCount(session)).toBe(0);
  });

  it('settles a stopped turn\'s screenshots when a later turn finishes', async () => {
    const controller = new AbortController();
    const session = sessionWith(2, 'abort', controller);
    await run(session, controller);
    await run(session);
    const fates = workingScreenshotFates(session.log.slice());
    expect(fates.closed.size).toBe(3);
    expect(fates.kept.size).toBe(1);
  });

  it('records nothing while MOXXY_WORKING_SCREENSHOTS=keep', async () => {
    process.env['MOXXY_WORKING_SCREENSHOTS'] = 'keep';
    const session = sessionWith(3, 'end_turn');
    await run(session);
    expect(settledCount(session)).toBe(0);
  });
});
