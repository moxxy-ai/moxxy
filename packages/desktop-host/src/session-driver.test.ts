/**
 * Regression: a turn parked on a human-in-the-loop loop-strategy approval
 * gate must survive a redundant pool change. A redundant `connected` pool
 * change must NOT dispose+recreate the driver underneath that turn — doing
 * so aborts the runner-side turn, and the post-approval execution step then
 * reports "did not complete cleanly".
 *
 * We drive a real RunnerServer + RemoteSession running a minimal mode that
 * parks the turn on `ctx.approval.confirm` (the same gate plan-execute /
 * research modes use), and assert:
 *   - `driver.wraps(session)` is true for the live session (the guard the
 *     IPC layer uses to skip a needless recreate), and
 *   - disposing the driver mid-approval aborts the turn (the hazard the
 *     guard avoids).
 */
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it } from 'vitest';
import { platformSocket } from '@moxxy/runner';
import { Session, autoAllowResolver, silentLogger } from '@moxxy/core';
import {
  asPluginId,
  asTurnId,
  assertDefined,
  createSessionGrants,
  defineMode,
  definePlugin,
  defineProvider,
  defineTool,
  openQuestionsFromEvents,
  z,
  type ComputerControlSnapshot,
  type ModeContext,
  type MoxxyEvent,
  type UserPromptAttachment,
} from '@moxxy/sdk';
import { FakeAgentProvider, FakeProvider, textReply, toolUseReply } from '@moxxy/testing';
import { defaultModePlugin } from '@moxxy/mode-default';
import {
  startRunnerServer,
  connectRemoteSession,
  type RunnerServer,
  type RemoteSession,
} from '@moxxy/runner';
import type { BrowserWindow } from 'electron';
import { SessionDriver } from './session-driver';
import { answerAsk } from './ask-broker';
import type { AskRequest } from '@moxxy/desktop-ipc-contract';

const GATE_MODE_NAME = 'test-gate';

/**
 * Minimal test-only mode: park on an approval gate, and on approval emit a
 * `plugin_event` with subtype `plan_completed` (the completion marker the
 * assertions wait for). Replaces the former plan-execute dependency — the
 * SessionDriver behaviour under test is mode-agnostic.
 */
const gateModePlugin = definePlugin({
  name: '@moxxy/test-gate-mode',
  version: '0.0.0',
  modes: [
    defineMode({
      name: GATE_MODE_NAME,
      description: 'test-only mode that parks on an approval gate then completes',
      run: async function* (ctx: ModeContext): AsyncIterable<MoxxyEvent> {
        let approved = true;
        if (ctx.approval) {
          try {
            const decision = await ctx.approval.confirm({
              title: 'Plan ready — review before executing',
              body: '1. step one\n2. step two',
              kind: 'test.plan',
              defaultOptionId: 'approve',
              options: [
                { id: 'approve', label: 'Approve and run', hotkey: 'a' },
                { id: 'cancel', label: 'Cancel this turn', hotkey: 'c', danger: true },
              ],
            });
            approved = decision.optionId === 'approve';
          } catch {
            approved = false;
          }
        }
        // Disposing the driver mid-approval cancels the parked ask (resolved to
        // the danger option) and aborts the turn — record the abort and never
        // reach plan_completed, mirroring how mode-tool-use bails on abort.
        if (ctx.signal.aborted || !approved) {
          yield await ctx.emit({
            type: 'abort',
            sessionId: ctx.sessionId,
            turnId: ctx.turnId,
            source: 'system',
            reason: 'gate cancelled',
          });
          return;
        }
        yield await ctx.emit({
          type: 'plugin_event',
          pluginId: asPluginId('@moxxy/test-gate-mode'),
          subtype: 'plan_completed',
          payload: {},
          sessionId: ctx.sessionId,
          turnId: ctx.turnId,
          source: 'plugin',
        });
      },
    }),
  ],
});

function tmpSocket(): string {
  const name = `moxxy-driver-${Math.random().toString(36).slice(2, 10)}`;
  return platformSocket(name, path.join(os.tmpdir(), `${name}.sock`));
}

/** Minimal stand-in for an Electron BrowserWindow — SessionDriver only
 *  touches window.isDestroyed / webContents.isDestroyed / webContents.send /
 *  once / removeListener. */
function fakeWindow(): {
  win: BrowserWindow;
  sent: Array<{ channel: string; payload: unknown }>;
} {
  const sent: Array<{ channel: string; payload: unknown }> = [];
  const emitter = new EventEmitter();
  const win = {
    isDestroyed: () => false,
    webContents: {
      isDestroyed: () => false,
      send: (channel: string, payload: unknown) => sent.push({ channel, payload }),
    },
    once: (ev: string, fn: () => void) => emitter.once(ev, fn),
    removeListener: (ev: string, fn: () => void) => emitter.removeListener(ev, fn),
  };
  return { win: win as unknown as BrowserWindow, sent };
}

const servers: RunnerServer[] = [];
const remotes: RemoteSession[] = [];

afterEach(async () => {
  await Promise.all(remotes.splice(0).map((r) => r.close()));
  await Promise.all(servers.splice(0).map((s) => s.close()));
});

function buildSession(provider: FakeProvider): Session {
  const session = new Session({
    cwd: process.cwd(),
    logger: silentLogger,
    permissionResolver: autoAllowResolver,
  });
  session.pluginHost.registerStatic(
    definePlugin({
      name: 'driver-test-shim',
      providers: [
        defineProvider({
          name: provider.name,
          models: [...provider.models],
          createClient: () => provider,
        }),
      ],
      tools: [
        defineTool({
          name: 'Write',
          description: 'write a file',
          inputSchema: z.object({ file_path: z.string(), content: z.string() }),
          permission: { action: 'prompt' },
          handler: (input) => `wrote ${input.file_path}`,
        }),
      ],
    }),
  );
  session.providers.setActive(provider.name);
  session.pluginHost.registerStatic(gateModePlugin);
  session.modes.setActive(GATE_MODE_NAME);
  return session;
}

async function serveGatedTurn(): Promise<RemoteSession> {
  // The gate mode never calls the provider; a trivial script suffices.
  const provider = new FakeProvider({ script: [textReply('ok')] });
  const socketPath = tmpSocket();
  const server = await startRunnerServer(buildSession(provider), { socketPath });
  servers.push(server);
  const remote = await connectRemoteSession({ socketPath, role: 'driver-test' });
  remotes.push(remote);
  return remote;
}

describe('SessionDriver approval-gate survival', () => {
  it('wraps() identifies the live session so the IPC layer can skip a recreate', async () => {
    const remote = await serveGatedTurn();
    const { win } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws');
    expect(driver.wraps(remote)).toBe(true);
    const other = await serveGatedTurn();
    expect(driver.wraps(other)).toBe(false);
    driver.dispose();
  });

  it('runs the gated turn to completion when the driver is left in place', async () => {
    const remote = await serveGatedTurn();
    const { win, sent } = fakeWindow();
    // The driver installs the broker-backed resolvers; the renderer (here,
    // this test) answers each ask.request through `answerAsk`. Auto-approve
    // the plan and allow every permission, mirroring a user clicking through.
    const stop = autoAnswer(sent, (req) =>
      req.kind === 'approval' ? { optionId: 'approve' } : { mode: 'allow_session' },
    );
    const driver = new SessionDriver(remote, win, 'ws');

    const { turnId } = await driver.runTurn('do the work');
    expect(turnId).toBeTruthy();
    expect(sent).toContainEqual({
      channel: 'runner.turn.started',
      payload: { workspaceId: 'ws', turnId, visibility: 'foreground' },
    });

    await waitFor(() =>
      remote.log
        .slice()
        .some((e) => e.type === 'plugin_event' && e.subtype === 'plan_completed'),
    );
    const errs = remote.log.ofType('error');
    expect(errs).toHaveLength(0);
    // The driver's pre-minted id must reach the runner (protocol v6): every
    // event of the turn carries THE id runTurn returned to the renderer —
    // that's what renderer-side per-turn filters (skill-generation preview,
    // turn hiding) key on. Previously the runner minted its own id and the
    // returned one matched nothing.
    const turnEvents = remote.log.slice();
    expect(turnEvents.length).toBeGreaterThan(0);
    expect(turnEvents.every((e) => e.turnId === turnId)).toBe(true);
    stop();
    driver.dispose();
  });

  it('broadcasts ask.resolved after any surface answers a permission prompt', async () => {
    const { remote, captured } = fakeRemote();
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-ask');

    assertDefined(captured.permission, 'captured permission resolver');
    const decision = captured.permission.check(
      { name: 'Write', input: { file_path: 'out.txt' } },
      { toolDescription: 'write a file' },
    );
    await waitFor(() => sent.some((f) => f.channel === 'ask.request'));

    const askFrame = sent.find((f) => f.channel === 'ask.request');
    assertDefined(askFrame, 'ask.request frame');
    const req = askFrame.payload as AskRequest;
    answerAsk(req.requestId, { mode: 'allow_session' } as never);

    await expect(decision).resolves.toEqual({ mode: 'allow_session', decidedNow: true });
    expect(sent).toContainEqual({
      channel: 'ask.resolved',
      payload: { workspaceId: 'ws-ask', requestId: req.requestId },
    });
    driver.dispose();
  });

  it('disposing the driver while parked on the approval aborts the turn (the hazard wraps() prevents)', async () => {
    const remote = await serveGatedTurn();
    const { win, sent } = fakeWindow();
    // Auto-allow permissions, but DO NOT answer the approval ask — leave the
    // turn parked at the human-in-the-loop gate, exactly as if the user were
    // still reading the plan in the bottom sheet.
    let approvalRaised = false;
    const stop = autoAnswer(sent, (req) => {
      if (req.kind === 'approval') {
        approvalRaised = true;
        return null; // park
      }
      return { mode: 'allow_session' };
    });
    const driver = new SessionDriver(remote, win, 'ws');
    await driver.runTurn('do the work');

    // Wait until the approval gate is reached.
    await waitFor(() => approvalRaised);

    // A bad pool change disposes the driver mid-approval. dispose() cancels
    // the pending ask AND aborts the in-flight turn — the runner-side turn
    // ends and the post-approval step can't run.
    driver.dispose();

    // The turn must NOT reach plan_completed.
    await waitFor(() => {
      const aborted = remote.log.slice().some((e) => e.type === 'abort');
      const completed = remote.log
        .slice()
        .some((e) => e.type === 'plugin_event' && e.subtype === 'plan_completed');
      const erred = remote.log.ofType('error').length > 0;
      return aborted || completed || erred;
    });
    const completed = remote.log
      .slice()
      .some((e) => e.type === 'plugin_event' && e.subtype === 'plan_completed');
    expect(completed).toBe(false);
    stop();
  });
});

/**
 * Poll the fake window's outbound IPC for `ask.request` frames and answer
 * each one through the broker (`answerAsk`), the same path the renderer's
 * `ask.respond` IPC handler uses. Returning `null` from `respond` parks the
 * ask (simulates a user still deciding). Returns a stop() to end polling.
 */
function autoAnswer(
  sent: Array<{ channel: string; payload: unknown }>,
  respond: (req: AskRequest) => { mode?: string; optionId?: string; text?: string } | null,
): () => void {
  const answered = new Set<string>();
  const timer = setInterval(() => {
    for (const frame of sent) {
      if (frame.channel !== 'ask.request') continue;
      const req = frame.payload as AskRequest;
      if (answered.has(req.requestId)) continue;
      const reply = respond(req);
      if (reply === null) {
        answered.add(req.requestId); // park, but don't re-evaluate
        continue;
      }
      answered.add(req.requestId);
      answerAsk(req.requestId, reply as never);
    }
  }, 3);
  return () => clearInterval(timer);
}

async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('waitFor: timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
}

/**
 * Minimal RemoteSession stand-in that just captures the permission resolver
 * the driver installs, so we can exercise auto-approve without a real runner.
 */
interface PermissionCheck {
  check: (
    call: { name: string; input: unknown },
    ctx: { toolDescription?: string },
  ) => Promise<{ mode: string }>;
}
function fakeRemote(options: {
  readonly runTurn?: (prompt: string, opts: unknown) => AsyncIterable<unknown>;
} = {}): {
  remote: RemoteSession;
  captured: { permission?: PermissionCheck };
  fireInfoChanged: () => void;
} {
  const captured: { permission?: PermissionCheck } = {};
  const infoListeners = new Set<() => void>();
  const remote = {
    log: { subscribe: () => () => undefined },
    setPermissionResolver: (r: PermissionCheck) => {
      captured.permission = r;
    },
    setApprovalResolver: () => undefined,
    runTurn: options.runTurn ?? (async function* runTurn() {}),
    onClose: () => undefined,
    onInfoChanged: (fn: () => void) => {
      infoListeners.add(fn);
      return () => infoListeners.delete(fn);
    },
    onSurfaceData: () => () => undefined,
    onReset: () => () => undefined,
    questions: { attachSurface: () => () => undefined, answer: async () => undefined },
    // A runner that predates the shared auto-approve switch reports none.
    getInfo: () => ({}),
  };
  return {
    remote: remote as unknown as RemoteSession,
    captured,
    fireInfoChanged: () => {
      for (const fn of infoListeners) fn();
    },
  };
}

describe('SessionDriver auto-approve', () => {
  it('allows tool calls without raising an ask when auto-approve is on', async () => {
    const { remote, captured } = fakeRemote();
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws');
    driver.setAutoApprove(true);

    assertDefined(captured.permission, 'captured permission resolver');
    const res = await captured.permission.check({ name: 'Write', input: {} }, {});

    expect(res).toEqual({ mode: 'allow', decidedNow: true });
    expect(sent.some((f) => f.channel === 'ask.request')).toBe(false);
    driver.dispose();
  });

  it('marks an answered ask as decided now, and a cancelled one as a plain deny', async () => {
    const { remote, captured } = fakeRemote();
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws');

    assertDefined(captured.permission, 'captured permission resolver');
    const pending = captured.permission.check({ name: 'computer_run', input: { app: 'Notes' } }, {});
    await waitFor(() => sent.some((f) => f.channel === 'ask.request'));
    const ask = sent.find((f) => f.channel === 'ask.request');
    assertDefined(ask, 'ask request');
    answerAsk((ask.payload as { requestId: string }).requestId, { mode: 'allow_session' });

    expect(await pending).toEqual({ mode: 'allow_session', decidedNow: true });
    driver.dispose();
  });

  it('falls back to asking the renderer when auto-approve is off', async () => {
    const { remote, captured } = fakeRemote();
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws');

    // Don't answer — leave the ask parked, like a user still deciding.
    assertDefined(captured.permission, 'captured permission resolver');
    const p = captured.permission.check({ name: 'Write', input: {} }, {});
    await waitFor(() => sent.some((f) => f.channel === 'ask.request'));
    expect(sent.some((f) => f.channel === 'ask.request')).toBe(true);

    // Disposing cancels the parked ask; the resolver fails closed to deny.
    driver.dispose();
    const res = await p;
    expect(res.mode).toBe('deny');
  });
});

describe('SessionDriver shared auto-approve', () => {
  async function serveConversation(): Promise<{ session: Session; socketPath: string }> {
    const socketPath = tmpSocket();
    const session = buildSession(new FakeProvider({ script: [textReply('ok')] }));
    servers.push(await startRunnerServer(session, { socketPath }));
    return { session, socketPath };
  }

  async function attachDriver(socketPath: string) {
    const remote = await connectRemoteSession({ socketPath, role: 'driver-test' });
    remotes.push(remote);
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-chat');
    const autoApproveFrames = () =>
      sent.filter((f) => f.channel === 'session.autoApprove.changed').map((f) => f.payload);
    return { driver, autoApproveFrames };
  }

  it('shows auto-approve switched on by another client of the conversation (a channel bot)', async () => {
    const { session, socketPath } = await serveConversation();
    const { driver, autoApproveFrames } = await attachDriver(socketPath);

    await session.setAutoApprove(true);

    await waitFor(() => autoApproveFrames().length > 0);
    expect(autoApproveFrames()).toEqual([{ workspaceId: 'ws-chat', enabled: true }]);
    driver.dispose();
  });

  it('switching it in the app switches it for the whole conversation', async () => {
    const { session, socketPath } = await serveConversation();
    const { driver } = await attachDriver(socketPath);

    await driver.setAutoApprove(true);

    expect(session.getInfo().autoApprove).toBe(true);
    driver.dispose();
  });

  it('clears the chat when another client starts a new conversation (a channel bot’s /new)', async () => {
    const { session, socketPath } = await serveConversation();
    const remote = await connectRemoteSession({ socketPath, role: 'driver-test' });
    remotes.push(remote);
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-chat');

    await session.reset();

    await waitFor(() => sent.some((f) => f.channel === 'chat.cleared'));
    expect(sent.filter((f) => f.channel === 'chat.cleared').map((f) => f.payload)).toEqual([{ workspaceId: 'ws-chat' }]);
    driver.dispose();
  });

  it('opens a conversation that already has it on with it shown on', async () => {
    const { session, socketPath } = await serveConversation();
    await session.setAutoApprove(true);

    const { driver, autoApproveFrames } = await attachDriver(socketPath);

    expect(autoApproveFrames()).toEqual([{ workspaceId: 'ws-chat', enabled: true }]);
    driver.dispose();
  });
});

describe('SessionDriver, a turn another client runs', () => {
  /** A conversation whose turns block until aborted — the Discord bot hosts it. */
  async function serveBlocking(): Promise<{ session: Session; socketPath: string }> {
    const socketPath = tmpSocket();
    const session = buildSession(new FakeProvider({ script: [textReply('unused')] }));
    session.pluginHost.registerStatic(
      definePlugin({
        name: 'driver-test-blocking',
        modes: [
          defineMode({
            name: 'wait-mode',
            description: 'blocks until aborted',
            run: async function* (ctx: ModeContext): AsyncIterable<MoxxyEvent> {
              await new Promise<void>((resolve) => {
                if (ctx.signal.aborted) return resolve();
                ctx.signal.addEventListener('abort', () => resolve(), { once: true });
              });
            },
          }),
        ],
      }),
    );
    session.modes.setActive('wait-mode');
    servers.push(await startRunnerServer(session, { socketPath }));
    return { session, socketPath };
  }

  it('shows the bot’s turn as running, can stop it, and shows it done', async () => {
    const { session, socketPath } = await serveBlocking();
    const remote = await connectRemoteSession({ socketPath, role: 'driver-test' });
    remotes.push(remote);
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-chat');
    const frames = (channel: string) => sent.filter((f) => f.channel === channel).map((f) => f.payload);

    const turn = (async () => {
      for await (const _event of session.runTurn('from discord', { turnId: asTurnId('bot-turn') })) void _event;
    })();
    await waitFor(() => frames('runner.turn.started').length > 0);
    expect(frames('runner.turn.started')).toEqual([
      { workspaceId: 'ws-chat', turnId: 'bot-turn', visibility: 'foreground' },
    ]);
    expect(driver.activeForegroundTurnId()).toBe('bot-turn');

    driver.abortTurn('bot-turn');
    await turn;
    await waitFor(() => frames('runner.turn.complete').length > 0);
    expect(frames('runner.turn.complete')).toEqual([{ workspaceId: 'ws-chat', turnId: 'bot-turn', error: null }]);
    expect(driver.activeForegroundTurnId()).toBeNull();
    driver.dispose();
  });

  it('takes the question of such a turn away once the turn is stopped', async () => {
    const socketPath = tmpSocket();
    const agent = new FakeAgentProvider(async function* (req) {
      if (req.continuesAgentTurn) await req.host.approve({ callId: 'w1', name: 'Write', input: { file_path: 'a.txt' } });
      yield { type: 'message', text: 'ok' };
    });
    const session = buildSession(agent);
    session.pluginHost.registerStatic(defaultModePlugin);
    session.modes.setActive('default');
    servers.push(await startRunnerServer(session, { socketPath }));
    const remote = await connectRemoteSession({ socketPath, role: 'driver-test' });
    remotes.push(remote);
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-chat');
    await driver.runTurn('start a helper');
    await waitFor(() => sent.some((f) => f.channel === 'runner.turn.complete'));

    agent.startAgentTurn(String(session.id), 'A background task needs your permission');
    await waitFor(() => sent.some((f) => f.channel === 'ask.request'));
    const { requestId } = sent.find((f) => f.channel === 'ask.request')?.payload as AskRequest;
    const turnId = driver.activeForegroundTurnId();
    assertDefined(turnId, 'the agent’s turn');
    driver.abortTurn(turnId);

    await waitFor(() => sent.some((f) => f.channel === 'ask.resolved'));
    expect(sent).toContainEqual({ channel: 'ask.resolved', payload: { workspaceId: 'ws-chat', requestId } });
    driver.dispose();
  });

  it('ends the bot’s turn in every window when the chat’s process goes away', async () => {
    const { session, socketPath } = await serveBlocking();
    const remote = await connectRemoteSession({ socketPath, role: 'driver-test' });
    remotes.push(remote);
    const main = fakeWindow();
    const mini = fakeWindow();
    const driver = new SessionDriver(remote, main.win, 'ws-chat');
    driver.attachWindow(mini.win);
    const abort = new AbortController();
    const turn = (async () => {
      const opts = { turnId: asTurnId('bot-turn'), signal: abort.signal };
      for await (const _event of session.runTurn('from discord', opts)) void _event;
    })();
    await waitFor(() => mini.sent.some((f) => f.channel === 'runner.turn.started'));

    driver.dispose();

    const ended = { channel: 'runner.turn.complete', payload: { workspaceId: 'ws-chat', turnId: 'bot-turn', error: null } };
    expect(main.sent).toContainEqual(ended);
    expect(mini.sent).toContainEqual(ended);
    abort.abort();
    await turn;
  });
});

describe('SessionDriver Computer Use status', () => {
  it('forwards every Computer Use change to the window as it happens, and stops after dispose', async () => {
    const socketPath = tmpSocket();
    const session = buildSession(new FakeProvider({ script: [textReply('ok')] }));
    let push: (turns: ReadonlyArray<ComputerControlSnapshot>) => void = () => undefined;
    session.services.register('computerControl', {
      snapshot: async () => [],
      control: async () => undefined,
      subscribe: (listener: typeof push) => { push = listener; return () => { push = () => undefined; }; },
    });
    servers.push(await startRunnerServer(session, { socketPath }));
    const remote = await connectRemoteSession({ socketPath, role: 'driver-test' });
    remotes.push(remote);
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-cu');
    const frames = () => sent.filter((f) => f.channel === 'computer.changed').map((f) => f.payload);
    const turns = [{ sessionId: session.id, turnId: 't', state: 'paused_by_user', windowId: null }] as const;
    push(turns);
    await waitFor(() => frames().length > 0);
    expect(frames()).toEqual([{ workspaceId: 'ws-cu', turns }]);
    driver.dispose();
    push([]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(frames()).toHaveLength(1);
  });
});

describe('SessionDriver info-changed forwarding', () => {
  it("mirrors the runner's info.changed push as a session.info.changed IPC event", () => {
    const { remote, fireInfoChanged } = fakeRemote();
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-1');

    fireInfoChanged();
    const frames = sent.filter((f) => f.channel === 'session.info.changed');
    expect(frames).toHaveLength(1);
    const firstFrame = frames[0];
    assertDefined(firstFrame, 'info.changed frame');
    expect(firstFrame.payload).toEqual({ workspaceId: 'ws-1' });

    // After dispose the subscription is dropped — no more forwards.
    driver.dispose();
    fireInfoChanged();
    expect(sent.filter((f) => f.channel === 'session.info.changed')).toHaveLength(1);
  });
});

describe('SessionDriver inline attachments', () => {
  it('passes inline attachments directly to the remote session turn', async () => {
    const inlineAttachments: ReadonlyArray<UserPromptAttachment> = [
      {
        kind: 'image',
        content: 'AQID',
        mediaType: 'image/png',
        name: 'phone-screen.png',
      },
    ];
    let receivedPrompt = '';
    let receivedOpts: { attachments?: ReadonlyArray<UserPromptAttachment> } | null = null;
    const { remote } = fakeRemote({
      runTurn: async function* runTurn(
        prompt: string,
        opts: { attachments?: ReadonlyArray<UserPromptAttachment> },
      ) {
        receivedPrompt = prompt;
        receivedOpts = opts;
      },
    });
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-inline');

    await driver.runTurn('Przeanalizuj obraz', undefined, undefined, inlineAttachments);
    await waitFor(() => sent.some((frame) => frame.channel === 'runner.turn.complete'));

    expect(receivedPrompt).toBe('Przeanalizuj obraz');
    expect(receivedOpts?.attachments).toEqual(inlineAttachments);
    driver.dispose();
  });
});

describe('SessionDriver foreground turn status', () => {
  it('reports a real foreground turn only while its pump is alive', async () => {
    let release: (() => void) | null = null;
    const { remote } = fakeRemote({
      runTurn: async function* runTurn() {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      },
    });
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-live-status');
    const runTurn = driver.runTurn.bind(driver) as unknown as (
      prompt: string,
      model?: string,
      attachments?: ReadonlyArray<{ path: string; name: string }>,
      inlineAttachments?: ReadonlyArray<UserPromptAttachment>,
      visibility?: 'foreground' | 'background',
    ) => Promise<{ turnId: string }>;
    const status = driver as unknown as { activeForegroundTurnId: () => string | null };

    const { turnId } = await runTurn('foreground task', undefined, undefined, undefined, 'foreground');
    expect(status.activeForegroundTurnId()).toBe(turnId);

    assertDefined(release, 'parked foreground turn release');
    release();
    await waitFor(() => sent.some((frame) => frame.channel === 'runner.turn.complete'));
    expect(status.activeForegroundTurnId()).toBeNull();
    driver.dispose();
  });

  it('tells every window that a turn ended which the chat’s process took with it', async () => {
    const { remote } = fakeRemote({
      runTurn: async function* runTurn(_prompt, opts) {
        await new Promise<void>((_resolve, reject) => {
          (opts as { signal: AbortSignal }).signal.addEventListener('abort', () => reject(new Error('the process is gone')), { once: true });
        });
      },
    });
    const main = fakeWindow();
    const mini = fakeWindow();
    const driver = new SessionDriver(remote, main.win, 'ws-lost');
    driver.attachWindow(mini.win);
    const { turnId } = await driver.runTurn('a long task');
    await new Promise((resolve) => setImmediate(resolve));

    driver.dispose();

    const ended = {
      channel: 'runner.turn.complete',
      payload: { workspaceId: 'ws-lost', turnId, error: 'the process is gone' },
    };
    await waitFor(() => main.sent.some((frame) => frame.channel === 'runner.turn.complete'));
    expect(main.sent).toContainEqual(ended);
    expect(mini.sent).toContainEqual(ended);
  });

  it('does not expose a background settings task as the active chat turn', async () => {
    const { remote } = fakeRemote({
      runTurn: async function* runTurn() {
        await new Promise<void>(() => undefined);
      },
    });
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-background-status');
    const runTurn = driver.runTurn.bind(driver) as unknown as (
      prompt: string,
      model?: string,
      attachments?: ReadonlyArray<{ path: string; name: string }>,
      inlineAttachments?: ReadonlyArray<UserPromptAttachment>,
      visibility?: 'foreground' | 'background',
    ) => Promise<{ turnId: string }>;
    const status = driver as unknown as { activeForegroundTurnId: () => string | null };

    const { turnId } = await runTurn(
      'hidden settings task',
      undefined,
      undefined,
      undefined,
      'background',
    );
    expect(status.activeForegroundTurnId()).toBeNull();
    expect(sent).toContainEqual({
      channel: 'runner.turn.started',
      payload: { workspaceId: 'ws-background-status', turnId, visibility: 'background' },
    });
    driver.dispose();
  });
});

describe('SessionDriver background work', () => {
  it("stops one work the conversation's agent runs in the background, through the runner", async () => {
    const provider = new FakeAgentProvider(async function* () {
      yield { type: 'message', text: 'ok' };
    });
    provider.running.add('b1');
    const socketPath = tmpSocket();
    servers.push(await startRunnerServer(buildSession(provider), { socketPath }));
    const remote = await connectRemoteSession({ socketPath, role: 'driver-test' });
    remotes.push(remote);
    const { win } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-w');

    await expect(driver.stopBackgroundWork('b1')).resolves.toBe(true);
    await expect(driver.stopBackgroundWork('b1')).resolves.toBe(false);
    driver.dispose();
  });

  it("reads what a command of the conversation's agent prints, through the runner", async () => {
    const provider = new FakeAgentProvider(async function* () {
      yield { type: 'message', text: 'ok' };
    });
    provider.printed.set('b1', 'ready\n');
    const socketPath = tmpSocket();
    servers.push(await startRunnerServer(buildSession(provider), { socketPath }));
    const remote = await connectRemoteSession({ socketPath, role: 'driver-test' });
    remotes.push(remote);
    const driver = new SessionDriver(remote, fakeWindow().win, 'ws-w');

    await expect(driver.readBackgroundOutput('b1')).resolves.toBe('ready\n');
    await expect(driver.readBackgroundOutput('b9')).resolves.toBeNull();
    driver.dispose();
  });
});

describe('SessionDriver questions', () => {
  it('shows questions for the conversation while it runs, and answers them through the runner', async () => {
    const socketPath = tmpSocket();
    const session = buildSession(new FakeProvider({ script: [textReply('ok')] }));
    servers.push(await startRunnerServer(session, { socketPath }));
    const remote = await connectRemoteSession({ socketPath, role: 'driver-test' });
    remotes.push(remote);
    const { win } = fakeWindow();

    const driver = new SessionDriver(remote, win, 'ws-q');
    await waitFor(() => session.questions.surfaceCount === 1);

    const outcome = session.questions.ask({
      turnId: asTurnId('t1'),
      questions: [{ id: 'q1', question: 'Which colour?', options: [{ id: 'red', label: 'Red' }], multiSelect: false, allowOther: false }],
      signal: new AbortController().signal,
    });
    await waitFor(() => openQuestionsFromEvents(remote.log.slice()).length === 1);
    const id = String(openQuestionsFromEvents(remote.log.slice())[0]?.questionId);
    await driver.answerQuestion(id, { q1: { selected: ['red'] } });
    await expect(outcome).resolves.toEqual({ kind: 'answered', answers: { q1: { selected: ['red'] } } });

    driver.dispose();
    await waitFor(() => session.questions.surfaceCount === 0);
  });
});

describe('SessionDriver permission answers through a real tool loop', () => {
  type AskMode = 'allow' | 'allow_session' | 'allow_always' | 'deny';

  /** A conversation on the default tool loop with two tools that must ask. */
  function serveTools(script: ConstructorParameters<typeof FakeProvider>[0]['script']): Promise<{ session: Session; remote: RemoteSession }> {
    return serveToolsOn(new FakeProvider({ script }));
  }

  async function serveToolsOn(provider: FakeProvider): Promise<{ session: Session; remote: RemoteSession }> {
    const session = new Session({ cwd: process.cwd(), logger: silentLogger, permissionResolver: autoAllowResolver });
    session.pluginHost.registerStatic(
      definePlugin({
        name: 'driver-tools-shim',
        providers: [defineProvider({ name: provider.name, models: [...provider.models], createClient: () => provider })],
        tools: [
          defineTool({
            name: 'Write',
            description: 'write a file',
            inputSchema: z.object({ file_path: z.string(), content: z.string() }),
            permission: { action: 'prompt' },
            handler: (input) => `wrote ${input.file_path}`,
          }),
          defineTool({
            name: 'echo',
            description: 'echo the input text',
            inputSchema: z.object({ text: z.string() }),
            permission: { action: 'prompt' },
            handler: (input) => input.text,
          }),
          // Answering it grants something by itself, so a session grant covers only the same request.
          defineTool({
            name: 'grant',
            description: 'grant access to an app',
            inputSchema: z.object({ app: z.string(), reason: z.string() }),
            permission: { action: 'prompt', sessionScope: { inputKeys: ['app'] } },
            handler: (input) => `granted ${input.app}`,
          }),
        ],
      }),
    );
    session.providers.setActive(provider.name);
    session.pluginHost.registerStatic(defaultModePlugin);
    const socketPath = tmpSocket();
    servers.push(await startRunnerServer(session, { socketPath }));
    const remote = await connectRemoteSession({ socketPath, role: 'driver-test' });
    remotes.push(remote);
    return { session, remote };
  }

  /** Run one turn, answering every sheet the app raises as a person would. Returns the tools asked about. */
  async function runAnswering(remote: RemoteSession, sent: Array<{ channel: string; payload: unknown }>, answer: AskMode): Promise<string[]> {
    const before = sent.length;
    const answered = new Set<string>();
    let done = false;
    const turn = (async () => {
      for await (const _event of remote.runTurn('go')) void _event;
      done = true;
    })();
    while (!done) {
      for (const frame of sent.slice(before)) {
        if (frame.channel !== 'ask.request') continue;
        const ask = frame.payload as AskRequest;
        if (answered.has(ask.requestId)) continue;
        answered.add(ask.requestId);
        answerAsk(ask.requestId, { mode: answer });
      }
      await new Promise((r) => setTimeout(r, 5));
    }
    await turn;
    return sent
      .slice(before)
      .filter((f) => f.channel === 'ask.request')
      .map((f) => String((f.payload as AskRequest).tool?.name));
  }

  const twoWrites = [
    toolUseReply('Write', { file_path: 'a.txt', content: 'a' }),
    toolUseReply('Write', { file_path: 'b.txt', content: 'b' }),
    textReply('done'),
  ];

  it('"Allow once" lets one call run and asks again for the next one', async () => {
    const { remote } = await serveTools(twoWrites);
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-once');

    expect(await runAnswering(remote, sent, 'allow')).toEqual(['Write', 'Write']);
    expect(remote.log.ofType('tool_result').length).toBe(2);
    driver.dispose();
  });

  it('leaves a call only the person may allow to the person while auto-approve is on', async () => {
    const write = { name: 'Write', input: { file_path: '/elsewhere/notes.txt' } };
    const allowed: boolean[] = [];
    const agent = new FakeAgentProvider(async function* (req) {
      allowed.push((await req.host.approve({ callId: 'c1', ...write })).allow);
      allowed.push((await req.host.approve({ callId: 'c2', ...write, askPerson: true })).allow);
      yield { type: 'message', text: 'ok' };
    });
    const { remote } = await serveToolsOn(agent);
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-person');
    await driver.setAutoApprove(true);

    expect(await runAnswering(remote, sent, 'deny')).toEqual(['Write']);
    expect(allowed).toEqual([true, false]);
    driver.dispose();
  });

  it('"Allow for session" asks once and lets later calls of that tool run without asking', async () => {
    const { remote } = await serveTools(twoWrites);
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-session');

    expect(await runAnswering(remote, sent, 'allow_session')).toEqual(['Write']);
    expect(remote.log.ofType('tool_result').length).toBe(2);
    driver.dispose();
  });

  it('a session grant covers only the tool it was given for', async () => {
    const { remote } = await serveTools([
      toolUseReply('Write', { file_path: 'a.txt', content: 'a' }),
      toolUseReply('echo', { text: 'hi' }),
      toolUseReply('Write', { file_path: 'b.txt', content: 'b' }),
      textReply('done'),
    ]);
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-scope');

    expect(await runAnswering(remote, sent, 'allow_session')).toEqual(['Write', 'echo']);
    driver.dispose();
  });

  it('a session grant of a tool that narrows it covers only the same request', async () => {
    const { remote } = await serveTools([
      toolUseReply('grant', { app: 'Safari', reason: 'look' }),
      toolUseReply('grant', { app: 'Safari', reason: 'look again' }),
      toolUseReply('grant', { app: 'Terminal', reason: 'run' }),
      textReply('done'),
    ]);
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-narrow');

    expect(await runAnswering(remote, sent, 'allow_session')).toEqual(['grant', 'grant']);
    expect(remote.log.ofType('tool_result').length).toBe(3);
    driver.dispose();
  });

  it('"Always allow" of a tool that narrows it saves and covers only the same request', async () => {
    const { session, remote } = await serveTools([
      toolUseReply('grant', { app: 'Safari', reason: 'look' }),
      toolUseReply('grant', { app: 'Safari', reason: 'look again' }),
      toolUseReply('grant', { app: 'Terminal', reason: 'run' }),
      textReply('done'),
    ]);
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-always-narrow');

    expect(await runAnswering(remote, sent, 'allow_always')).toEqual(['grant', 'grant']);
    expect(remote.log.ofType('tool_result').length).toBe(3);
    await waitFor(() => session.permissions.policySnapshot.allow.length === 2);
    expect(session.permissions.policySnapshot.allow).toEqual([
      { name: 'grant', inputEquals: { app: 'Safari' } },
      { name: 'grant', inputEquals: { app: 'Terminal' } },
    ]);
    driver.dispose();
  });

  it('a session grant lasts across turns of the conversation', async () => {
    const { remote } = await serveTools([
      toolUseReply('Write', { file_path: 'a.txt', content: 'a' }),
      textReply('first'),
      toolUseReply('Write', { file_path: 'b.txt', content: 'b' }),
      textReply('second'),
    ]);
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-turns');

    expect(await runAnswering(remote, sent, 'allow_session')).toEqual(['Write']);
    expect(await runAnswering(remote, sent, 'allow_session')).toEqual([]);
    driver.dispose();
  });

  it('a session grant is still there when the conversation is connected again, until /new', async () => {
    const write = [toolUseReply('Write', { file_path: 'a.txt', content: 'a' }), textReply('done')];
    const { session, remote } = await serveTools([...write, ...write, ...write]);
    const grants = createSessionGrants();
    const first = fakeWindow();
    const lost = new SessionDriver(remote, first.win, 'ws-back', grants);
    expect(await runAnswering(remote, first.sent, 'allow_session')).toEqual(['Write']);
    lost.dispose();

    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-back', grants);
    expect(await runAnswering(remote, sent, 'allow_session')).toEqual([]);
    await session.reset();
    await waitFor(() => sent.some((f) => f.channel === 'chat.cleared'));
    expect(await runAnswering(remote, sent, 'allow_session')).toEqual(['Write']);
    driver.dispose();
  });

  it('a new conversation (/new) forgets the session grant and asks again', async () => {
    const { session, remote } = await serveTools([
      toolUseReply('Write', { file_path: 'a.txt', content: 'a' }),
      textReply('first'),
      toolUseReply('Write', { file_path: 'b.txt', content: 'b' }),
      textReply('second'),
    ]);
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-new');

    expect(await runAnswering(remote, sent, 'allow_session')).toEqual(['Write']);
    await session.reset();
    await waitFor(() => sent.some((f) => f.channel === 'chat.cleared'));
    expect(await runAnswering(remote, sent, 'allow_session')).toEqual(['Write']);
    driver.dispose();
  });

  it('an answer to a sheet from before /new is not a grant for the new conversation', async () => {
    const write = [toolUseReply('Write', { file_path: 'a.txt', content: 'a' }), textReply('done')];
    const { session, remote } = await serveTools([...write, ...write]);
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-late');
    const turn = (async () => {
      for await (const event of remote.runTurn('go')) void event;
    })();
    await waitFor(() => sent.some((f) => f.channel === 'ask.request'));

    await session.reset();
    await waitFor(() => sent.some((f) => f.channel === 'chat.cleared'));
    answerAsk((sent.find((f) => f.channel === 'ask.request')?.payload as AskRequest).requestId, { mode: 'allow_session' });
    await turn;

    expect(await runAnswering(remote, sent, 'deny')).toEqual(['Write']);
    driver.dispose();
  });

  it('a denied call is not remembered: the next call of the tool asks again', async () => {
    const { remote } = await serveTools(twoWrites);
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-deny');

    expect(await runAnswering(remote, sent, 'deny')).toEqual(['Write', 'Write']);
    driver.dispose();
  });

  it('forwards ephemeral runner.turn.activity including waiting_approval without polluting the event log', async () => {
    const { session, remote } = await serveTools([
      toolUseReply('Write', { file_path: 'a.txt', content: 'a' }),
      textReply('done'),
    ]);
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-activity');

    const { turnId } = await driver.runTurn('write a.txt');
    await waitFor(() => sent.some((f) => f.channel === 'ask.request'));
    await waitFor(() =>
      sent.some(
        (f) =>
          f.channel === 'runner.turn.activity' &&
          (f.payload as { activity?: { phase?: string } }).activity?.phase === 'waiting_approval',
      ),
    );
    const ask = sent.find((f) => f.channel === 'ask.request')?.payload as AskRequest;
    answerAsk(ask.requestId, { mode: 'allow' });
    await waitFor(() => sent.some((f) => f.channel === 'runner.turn.complete' && (f.payload as { turnId?: string }).turnId === turnId));

    const activityFrames = sent
      .filter((f) => f.channel === 'runner.turn.activity')
      .map((f) => (f.payload as { workspaceId: string; activity: { phase?: string; turnId: string } }));
    expect(activityFrames.every((f) => f.workspaceId === 'ws-activity' && f.activity.turnId === turnId)).toBe(true);
    expect(activityFrames.map((f) => f.activity.phase)).toContain('waiting_approval');
    expect(session.log.slice().every((e) => (e.type as string) !== 'activity')).toBe(true);
    driver.dispose();
  });

  it('says it waits for approval only when it does, not for a call a session grant already covers', async () => {
    const { remote } = await serveTools(twoWrites);
    const { win, sent } = fakeWindow();
    const driver = new SessionDriver(remote, win, 'ws-granted');
    const waits = () =>
      sent.filter((f) => f.channel === 'runner.turn.activity' && (f.payload as { activity: { phase?: string } }).activity.phase === 'waiting_approval').length;

    const { turnId } = await driver.runTurn('write both');
    await waitFor(() => sent.some((f) => f.channel === 'ask.request') && waits() === 1);
    answerAsk((sent.find((f) => f.channel === 'ask.request')?.payload as AskRequest).requestId, { mode: 'allow_session' });
    await waitFor(() => sent.some((f) => f.channel === 'runner.turn.complete' && (f.payload as { turnId?: string }).turnId === turnId));

    expect(remote.log.ofType('tool_result').length).toBe(2);
    expect(waits()).toBe(1);
    driver.dispose();
  });
});
