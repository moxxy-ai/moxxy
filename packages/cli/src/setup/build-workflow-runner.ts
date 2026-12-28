import { randomBytes } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { createSubagentSpawner, createWorkflowToolRunner, resolveTurnModel, type Session } from '@moxxy/core';
import { asPluginId, type EmittedEvent, type WorkflowRunResult } from '@moxxy/sdk';
import { moxxyPath, writeFileAtomic } from '@moxxy/sdk/server';
import {
  WORKFLOWS_PLUGIN_NAME,
  type WorkflowStore,
  defaultWorkflowRunStore,
  resumeWorkflowRun,
  runWorkflow,
} from '@moxxy/plugin-workflows';
import type { WorkflowApprovalExecution } from './workflow-approval-scope.js';

export interface MiniLogger {
  info?(msg: string, meta?: Record<string, unknown>): void;
  warn?(msg: string, meta?: Record<string, unknown>): void;
  error?(msg: string, meta?: Record<string, unknown>): void;
}

const PLUGIN_ID = asPluginId(WORKFLOWS_PLUGIN_NAME);

export interface WorkflowRunNowInput {
  name: string;
  signal?: AbortSignal;
  model?: string;
  inputs?: Record<string, unknown>;
  trigger?: string;
  /**
   * The afterWorkflow causal chain that led to this run (oldest first).
   * Carried per-run — NOT shared state — so concurrent independent fires
   * can't poison each other; it rides the `workflow_completed` payload as
   * `triggerChain` and is what lets the subscription refuse cycles.
   */
  chain?: ReadonlyArray<string>;
}

export interface WorkflowRunner {
  /** Whether a run goes on, also one that waits for an approval. */
  readonly busy: boolean;
  runNow(input: WorkflowRunNowInput): Promise<WorkflowRunResult>;
  resumeNow(runId: string, reply: string): Promise<WorkflowRunResult>;
}

/**
 * Build the autonomous workflow runner: a subagent spawner + the DAG engine +
 * inbox delivery. `runNow` starts a run (guarding double-fires via an in-flight
 * set); `resumeNow` feeds an operator reply into a paused (`awaitInput`) run.
 */
export function buildWorkflowRunner(args: {
  session: Session;
  store: WorkflowStore;
  logger?: MiniLogger;
  approvalExecution?: WorkflowApprovalExecution;
  recordDir?: string;
}): WorkflowRunner {
  const { session, store, logger } = args;
  const inFlight = new Set<string>();
  let runs = 0;
  const counted =
    <A extends unknown[]>(run: (...args: A) => Promise<WorkflowRunResult>) =>
    async (...args: A): Promise<WorkflowRunResult> => {
      runs += 1;
      try {
        return await run(...args);
      } finally {
        runs -= 1;
      }
    };

  async function runNow(input: WorkflowRunNowInput): Promise<WorkflowRunResult> {
    // Any process may fire a schedule, also of a workflow another one saved since this one read them.
    await store.load();
    const entry = await store.get(input.name);
    if (!entry) {
      return {
        ok: false,
        status: 'failed',
        steps: [],
        output: '',
        error: `no workflow named "${input.name}"`,
      };
    }
    if (inFlight.has(input.name)) {
      return {
        ok: false,
        status: 'failed',
        steps: [],
        output: '',
        error: `workflow "${input.name}" is already running`,
      };
    }
    inFlight.add(input.name);
    try {
      const parentSignal = input.signal
        ? AbortSignal.any([session.signal, input.signal])
        : session.signal;
      parentSignal.throwIfAborted();
      const turnId = session.startTurn().turnId;
      const execute = (signal = parentSignal) => {
        const spawner = createSubagentSpawner({
          parentSession: session,
          parentTurnId: turnId,
          parentSignal: signal,
          parentModel: input.model ?? activeModel(session),
        });
        return runWorkflow(
          entry.workflow,
          {
            spawner,
            tools: createWorkflowToolRunner(session, turnId, spawner),
            lookup: {
              skill: (n) => session.skills.byName(n),
              workflow: (n) => store.lookup(n),
            },
            signal,
            ...(input.inputs ? { inputs: input.inputs } : {}),
            trigger: input.trigger ?? 'auto',
            now: () => Date.now(),
            emit: (subtype, payload) =>
              void session.log.append({
                type: 'plugin_event',
                sessionId: session.id,
                turnId,
                source: 'plugin',
                pluginId: PLUGIN_ID,
                subtype,
                // Stamp the causal chain onto the completion event so the
                // afterWorkflow subscription can detect cycles/depth per-run.
                payload:
                  subtype === 'workflow_completed' && input.chain && input.chain.length > 0
                    ? { ...(payload as Record<string, unknown>), triggerChain: [...input.chain] }
                    : payload,
              } as EmittedEvent),
            ...(logger ? { logger } : {}),
          },
          {
            executor: session.workflowExecutors.getActive(),
            ...(args.recordDir ? { recordDir: args.recordDir } : {}),
          },
        );
      };
      const result = await (args.approvalExecution
        ? args.approvalExecution.run(input.name, String(turnId), parentSignal, execute, entry.workflow)
        : execute());
      // A `paused` result is NOT terminal: the run is parked on an awaitInput
      // step waiting for an operator reply (resume). Delivering it to the inbox
      // would falsely present a half-done run as complete. Don't deliver, and
      // surface the paused status to the caller. (In practice awaitInput is
      // gated at validate/save time, so this is a defense-in-depth guard.)
      if (result.status === 'paused') {
        logger?.warn?.('workflows: run paused awaiting operator input; not delivering to inbox', {
          workflow: input.name,
          runId: result.runId,
        });
        return result;
      }
      await deliverToInbox(entry.workflow, result, logger);
      return result;
    } finally {
      inFlight.delete(input.name);
    }
  }

  /**
   * Resume a paused (`awaitInput`) run: feed the operator's reply into the
   * retained child session and drive the rest of the DAG. The retained child
   * lives in this runner process's registry (set when the run paused), so the
   * spawner's `continue` finds it. A run that COMPLETES (or fails) here IS
   * terminal — deliver it to the inbox just like a clean `runNow` (the paused
   * run was withheld earlier). If the resume itself pauses again (a workflow
   * with multiple awaitInput steps), it stays parked for the next reply.
   */
  async function resumeNow(runId: string, reply: string): Promise<WorkflowRunResult> {
    const checkpoint = await defaultWorkflowRunStore.load(runId);
    // Apply the same in-flight guard as runNow, keyed by the checkpoint's
    // workflow name: a resume drives the rest of the DAG (and delivers to the
    // inbox), so letting it race a concurrent runNow of the same workflow would
    // run two executions at once — doubling side effects and inbox deliveries.
    // A checkpoint with no identifiable workflow name (missing/corrupted/legacy)
    // can't be guarded by the in-flight set, so a resume would silently race a
    // concurrent runNow. Refuse rather than proceed unguarded.
    if (!checkpoint || !checkpoint.workflow.name) {
      return {
        ok: false,
        status: 'failed',
        steps: [],
        output: '',
        error: `no resumable run "${runId}"`,
      };
    }
    const name = checkpoint.workflow.name;
    if (inFlight.has(name)) {
      return {
        ok: false,
        status: 'failed',
        steps: [],
        output: '',
        error: `workflow "${name}" is already running`,
      };
    }
    inFlight.add(name);
    try {
      const turnId = session.startTurn().turnId;
      const execute = (signal = session.signal) => {
        const spawner = createSubagentSpawner({
          parentSession: session,
          parentTurnId: turnId,
          parentSignal: signal,
          parentModel: activeModel(session),
        });
        return resumeWorkflowRun(
          runId,
          reply,
          {
            spawner,
            tools: createWorkflowToolRunner(session, turnId, spawner),
            lookup: {
              skill: (n) => session.skills.byName(n),
              workflow: (n) => store.lookup(n),
            },
            signal,
            now: () => Date.now(),
            emit: (subtype, payload) =>
              void session.log.append({
                type: 'plugin_event',
                sessionId: session.id,
                turnId,
                source: 'plugin',
                pluginId: PLUGIN_ID,
                subtype,
                payload,
              } as EmittedEvent),
            ...(logger ? { logger } : {}),
          },
          defaultWorkflowRunStore,
        );
      };
      const result = await (args.approvalExecution
        ? args.approvalExecution.run(name, String(turnId), session.signal, execute, checkpoint.workflow)
        : execute());
      // A still-paused result (a second awaitInput) is non-terminal — withhold it
      // exactly like runNow. A completed/failed result IS terminal: deliver it.
      if (result.status === 'paused') {
        logger?.warn?.(
          'workflows: run paused again awaiting operator input; not delivering to inbox',
          {
            runId: result.runId,
          },
        );
        return result;
      }
      // Resolve the workflow name from the checkpoint for inbox delivery metadata.
      // `checkpoint.workflow` is guaranteed by the `!name` guard above.
      await deliverToInbox(checkpoint.workflow, result, logger);
      return result;
    } finally {
      inFlight.delete(name);
    }
  }

  return {
    get busy() {
      return runs > 0;
    },
    runNow: counted(runNow),
    resumeNow: counted(resumeNow),
  };
}

/**
 * Model for trigger-spawned workflow children. Prefers the model the user's
 * conversation last actually ran on (`session.lastResolvedModel`, recorded by
 * runTurn) over the provider's first descriptor — the descriptor list often
 * leads with a model the user isn't using. Exported for tests. The 'default'
 * terminal fallback matches runTurn's own resolution.
 */
export function activeModel(session: Session): string {
  const provider = safeActiveProvider(session);
  return (provider ? resolveTurnModel(session, provider) : session.lastResolvedModel) ?? 'default';
}

export function safeActiveProvider(
  session: Session,
): ReturnType<Session['providers']['getActive']> | null {
  try {
    return session.providers.getActive();
  } catch {
    return null;
  }
}

export async function deliverToInbox(
  workflow: import('@moxxy/sdk').Workflow,
  result: WorkflowRunResult,
  logger?: MiniLogger,
): Promise<void> {
  if (workflow.delivery && workflow.delivery.inbox === false) return;
  try {
    const dir = moxxyPath('inbox');
    await fsp.mkdir(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    // Append a short random suffix so two completions of the SAME workflow in
    // one millisecond (rapid afterWorkflow re-fires, a resume racing a runNow)
    // can't produce the identical path and silently overwrite each other's
    // deliverable — mirroring the engine's run-record naming (engine.ts).
    const suffix = randomBytes(4).toString('hex');
    const file = path.join(dir, `${stamp}-${workflow.name}-${suffix}.md`);
    const header = [
      '---',
      `workflow: ${workflow.name}`,
      `firedAt: ${new Date().toISOString()}`,
      workflow.delivery?.channel ? `channel: ${workflow.delivery.channel}` : null,
      `outcome: ${result.status === 'cancelled' ? 'cancelled' : result.ok ? 'ok' : 'error'}`,
      '---',
      '',
    ]
      .filter((l) => l !== null)
      .join('\n');
    const body = result.error ? `**error:** ${result.error}\n\n${result.output}` : result.output;
    await writeFileAtomic(file, header + body + '\n');
  } catch (err) {
    logger?.warn?.('workflows: inbox delivery failed', {
      err: err instanceof Error ? err.message : String(err),
    });
  }
}
