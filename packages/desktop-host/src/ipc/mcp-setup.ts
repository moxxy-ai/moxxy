import { randomUUID } from 'node:crypto';
import { waitFor, type MoxxyEvent } from '@moxxy/sdk';
import { questionRecord, type OpenQuestion } from '@moxxy/sdk/questions';
import type { IpcEvents } from '@moxxy/desktop-ipc-contract';
import { broadcastHostEvent } from '../event-bus';
import type { RunnerPool } from '../runner-pool';
import type { RunnerSupervisor } from '../runner-supervisor';
import { redactSecrets } from '../security';
import { SessionDriver } from '../session-driver';
import { getSessionModel, getSessionModelContextWindow } from '../session-models';
import { MCP_PROMPT_TEMPLATE } from './mcp-prompt';
import { handle, publishDriver, resolveCtx, unpublishDriver } from './shared';

const tasksByPool = new WeakMap<RunnerPool, Map<string, AbortController>>();
const START_TIMEOUT_MS = 30_000;
const SETUP_TIMEOUT_MS = 180_000;

export function registerMcpSetupHandlers(pool: RunnerPool): void {
  const tasks = tasksByPool.get(pool) ?? new Map<string, AbortController>();
  tasksByPool.set(pool, tasks);
  handle('settings.mcpCancelGenerate', async ({ taskId }) => {
    tasks.get(taskId)?.abort();
  });
  handle('settings.mcpGenerate', async ({ workspaceId, taskId, description }) => {
    const { session, supervisor: owner } = resolveCtx(pool, { workspaceId });
    const info = session.getInfo();
    if (!info.activeProvider) throw new Error('Choose a model before generating an MCP configuration.');
    if (tasks.has(taskId)) throw new Error('This setup is already running.');

    const controller = new AbortController();
    tasks.set(taskId, controller);
    const { signal } = controller;
    const model = getSessionModel(workspaceId) ?? info.defaultModel;
    const contextWindow = getSessionModelContextWindow(workspaceId);
    const activity = new McpSetupActivity(taskId);
    const driverId = `mcp-setup-${taskId}`;
    let supervisor: RunnerSupervisor | undefined;
    let driver: SessionDriver | undefined;
    try {
      // Use a host-generated socket id so renderer input cannot influence its path.
      supervisor = await pool.startTransient(randomUUID(), owner.getCwd());
      const helper = await waitForHelper(supervisor, signal);
      if (helper.getInfo().activeProvider !== info.activeProvider) {
        await helper.setActiveProvider(info.activeProvider);
      }
      if (info.reasoningEffort !== helper.getInfo().reasoningEffort) {
        await helper.providerAdmin.setReasoning(info.reasoningEffort ?? 'off');
      }
      if (info.fast !== undefined) await helper.providerAdmin.setFast(info.fast);
      signal.throwIfAborted();
      driver = new SessionDriver(helper, activity, driverId);
      publishDriver(driverId, driver);
      await driver.setAutoApprove(info.autoApprove === true);
      signal.throwIfAborted();

      const { turnId } = await driver.runTurn(MCP_PROMPT_TEMPLATE(description), model, undefined, undefined, 'foreground', contextWindow);
      const done = await waitFor(() => activity.turnFinished, {
        wakeOn: [activity.subscribe],
        timeoutMs: SETUP_TIMEOUT_MS,
        signal,
      });
      if (done.status !== 'ready') driver.abortTurn(turnId);
      if (activity.added.size === 0) {
        if (done.status === 'timeout') throw new Error('MCP setup timed out. Check the server details and try again.');
        signal.throwIfAborted();
        const reason = activity.toolError ?? userError(activity.turnFinished?.error ?? undefined) ?? activity.reply;
        throw new Error(reason || 'The agent finished without adding a server. Check the server details and try again.');
      }

      // The config is shared, but the existing chat has its own tool registry.
      // Drop the helper's transports before the chat connects to the new server.
      driver.dispose();
      unpublishDriver(driverId);
      driver = undefined;
      await pool.stopTransient(supervisor);
      supervisor = undefined;
      return await Promise.all([...activity.added].map(async ([name, toolCount]) => {
        const attached = await session.mcpAdmin.enableAndAttach(name).catch(() => null);
        return { name, ok: true as const, toolCount, ...(!attached ? { needsReconnect: true } : {}) };
      }));
    } finally {
      tasks.delete(taskId);
      if (driver) {
        unpublishDriver(driverId);
        driver.dispose();
      }
      if (supervisor) await pool.stopTransient(supervisor);
    }
  });
}

async function waitForHelper(supervisor: RunnerSupervisor, signal: AbortSignal) {
  const outcome = await waitFor(() => {
    const remote = supervisor.remote();
    if (remote) return remote;
    const { phase } = supervisor.snapshot();
    if (phase.phase === 'failed') throw new Error(phase.error);
    if (phase.phase === 'cli-missing' || phase.phase === 'protocol-incompatible') {
      throw new Error(phase.hint ?? 'The MCP setup runtime could not start.');
    }
  }, {
    wakeOn: [(wake) => {
      supervisor.on('change', wake);
      return () => supervisor.off('change', wake);
    }],
    timeoutMs: START_TIMEOUT_MS,
    signal,
  });
  signal.throwIfAborted();
  if (outcome.status !== 'ready') throw new Error('Timed out starting MCP setup. Try again.');
  return outcome.value;
}

class McpSetupActivity {
  readonly added = new Map<string, number>();
  turnFinished: { error: string | null } | undefined;
  toolError: string | undefined;
  reply: string | undefined;
  private readonly calls = new Map<string, boolean>();
  private readonly listeners = new Set<() => void>();
  private question: OpenQuestion | null = null;

  constructor(private readonly taskId: string) {}

  readonly subscribe = (wake: () => void): (() => void) => {
    this.listeners.add(wake);
    return () => this.listeners.delete(wake);
  };

  broadcast<K extends keyof IpcEvents>(channel: K, payload: IpcEvents[K]): void {
    switch (channel) {
      case 'ask.request':
      case 'ask.resolved':
        broadcastHostEvent(channel, payload);
        break;
      case 'runner.event':
        this.observe((payload as IpcEvents['runner.event']).event);
        break;
      case 'runner.turn.complete':
        this.turnFinished = { error: (payload as IpcEvents['runner.turn.complete']).error };
        for (const wake of this.listeners) wake();
        break;
    }
  }

  private observe(event: MoxxyEvent): void {
    const record = questionRecord(event);
    if (record?.kind === 'asked') {
      this.question = record;
      broadcastHostEvent('settings.mcpSetupQuestion', { taskId: this.taskId, question: this.question });
    } else if (record?.kind === 'resolved' && record.questionId === this.question?.questionId) {
      this.question = null;
      broadcastHostEvent('settings.mcpSetupQuestion', { taskId: this.taskId, question: null });
    }

    if (event.type === 'assistant_message') this.reply = userError(event.content);
    if (event.type === 'tool_call_requested' && event.executedBy !== 'provider') {
      if (event.name !== 'mcp_test_server' && event.name !== 'mcp_add_server') return;
      const adding = event.name === 'mcp_add_server';
      this.calls.set(event.callId, adding);
      this.toolError = undefined;
      broadcastHostEvent('settings.mcpSetupProgress', { taskId: this.taskId, step: adding ? 'adding' : 'testing' });
    }
    if (event.type !== 'tool_result') return;
    const adding = this.calls.get(event.callId);
    if (adding === undefined) return;
    this.calls.delete(event.callId);
    if (!event.ok) this.toolError = userError(event.error?.message);
    else if (event.output && typeof event.output === 'object' && 'ok' in event.output && event.output.ok === false) {
      const problem = 'error' in event.output ? event.output.error : undefined;
      if (typeof problem === 'string') this.toolError = userError(problem);
    }
    if (!event.ok || !adding || !event.output || typeof event.output !== 'object') return;
    const output = event.output;
    if ('ok' in output && output.ok === true && 'name' in output && typeof output.name === 'string'
        && 'tools' in output && Array.isArray(output.tools)) {
      this.added.set(output.name, output.tools.length);
    }
  }
}

function userError(message?: string): string | undefined {
  return message?.trim() ? redactSecrets(message).trim().slice(0, 420) : undefined;
}
