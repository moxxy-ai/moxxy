import { broadcastHostEvent } from '../event-bus';
import { systemCall, systemErrorCode, type Failure } from '@moxxy/desktop-ipc-contract/error-report';
import type { IpcCommandName } from '@moxxy/desktop-ipc-contract';
import type { Action, Observation, Outcome, metrics } from '@moxxy/desktop-ipc-contract/telemetry';
import { consentAtStart, recordFeatureUsed, recordActivity, recordIdle, recordMeasurement, recordSetupResult } from './analytics';
import { captureError, recordDiagnosticStep, updateDiagnosticState } from './error-reports';

export const elapsedMs = (start: number): number => Math.min(86_400_000, Math.max(0, Math.round(performance.now() - start)));

export function timing(metric: typeof metrics[number], durationMs: number): void {
  void recordMeasurement({ name: 'desktop_performance', data: { metric, durationMs } });
}

export function action(action: Action, outcome: Outcome, durationMs?: number): void {
  recordDiagnosticStep(action, outcome);
  void recordMeasurement({ name: 'desktop_action', data: { action, outcome, durationMs } });
}

export async function observe(signal: Observation): Promise<void> {
  switch (signal.kind) {
    case 'activity': return recordActivity();
    case 'idle': return recordIdle();
    case 'view':
      updateDiagnosticState({ view: signal.view });
      recordDiagnosticStep('view', undefined, signal.view);
      return recordMeasurement({ name: 'desktop_view', data: { view: signal.view } });
    case 'long_task': return timing('long_task', signal.durationMs);
    case 'stream': return updateDiagnosticState({ streaming: signal.streaming });
    case 'composer': return updateDiagnosticState({ hasAttachments: signal.hasAttachments });
    case 'startup': return timing('startup', signal.durationMs);
    case 'action': {
      const { action, outcome, category } = signal;
      recordDiagnosticStep(action, outcome);
      return recordMeasurement({ name: 'desktop_action', data: { action, outcome, category } });
    }
    case 'setup':
      recordDiagnosticStep('setup');
      return recordMeasurement({ name: 'desktop_setup', data: { step: signal.step } });
    case 'state': {
      const { workspaceCount, connected, hasWorkspace, streaming, hasAttachments } = signal;
      return updateDiagnosticState({ workspaceCount, connected, hasWorkspace,
        ...(streaming !== undefined ? { streaming } : {}), ...(hasAttachments !== undefined ? { hasAttachments } : {}) });

    }
  }
}

const commands: Partial<Record<IpcCommandName, Action>> = {
  'desks.createDefault': 'workspace_create', 'desks.create': 'workspace_create', 'desks.remove': 'workspace_delete', 'desks.setActive': 'workspace_switch',
  'sessions.create': 'chat_create', 'sessions.remove': 'chat_delete', 'sessions.setActive': 'chat_open',
  'session.newSession': 'chat_create', 'session.runTurn': 'send', 'session.abortTurn': 'cancel',
  'session.setModel': 'model_change', 'session.synthesize': 'read_aloud', 'session.transcribe': 'dictate',
  'voice.live.start': 'call', 'workflows.run': 'workflow_run', 'workflows.save': 'workflow_create',
  'scheduler.create': 'schedule_create', 'settings.writeSkill': 'skill_install',
  'settings.mcpAddServers': 'mcp_configure', 'settings.mcpToggle': 'mcp_configure',
  'settings.mcpSetSource': 'mcp_configure', 'channels.start': 'channel_use',
  'channels.openChat': 'channel_use', 'channels.saveConfig': 'channel_setup',
  'app.checkUpdate': 'update_check', 'app.updateAll': 'update_install',
  'app.updateShell': 'update_install', 'app.updateDashboard': 'update_install',
  'onboarding.provisionProvider': 'setup', 'onboarding.saveProviderKey': 'setup',
  'onboarding.installNode': 'node_install', 'onboarding.installMoxxyCli': 'cli_install',
};

const failures: Partial<Record<Action, string>> = {
  workspace_create: 'WORKSPACE_INIT_FAILED', workspace_switch: 'WORKSPACE_INIT_FAILED',
  workspace_delete: 'WORKSPACE_DELETE_FAILED', setup: 'PROVIDER_SETUP_FAILED',
  browser: 'BROWSER_NAVIGATION_FAILED', computer: 'COMPUTER_ACTION_FAILED',
  terminal: 'TERMINAL_EXECUTION_FAILED', bash: 'TERMINAL_EXECUTION_FAILED',
  dictate: 'VOICE_TRANSCRIPTION_FAILED', call: 'VOICE_CALL_FAILED', read_aloud: 'VOICE_SYNTHESIS_FAILED',
  workflow_run: 'WORKFLOW_EXECUTION_FAILED', update_install: 'UPDATE_INSTALL_FAILED',
  send: 'MODEL_RESPONSE_FAILED', runner_disconnected: 'RUNNER_NOT_CONNECTED',
  node_install: 'RUNTIME_INSTALL_FAILED', cli_install: 'CLI_INSTALL_FAILED',
};

/** The operating system's code (`EISDIR`) and call (`open`) behind an error, also when it is wrapped. */
export function systemFailure(error: unknown): Failure | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    const { code, syscall } = current as { code?: unknown; syscall?: unknown };
    if (typeof code === 'string' && /^E[A-Z0-9_]{2,20}$/.test(code)) {
      const known = systemErrorCode.safeParse(code);
      const call = typeof syscall === 'string' ? systemCall.safeParse(syscall) : null;
      return {
        source: 'system', cause: known.success ? known.data : 'other',
        ...(call ? { syscall: call.success ? call.data : 'other' } : {}),
      };
    }
    current = current.cause;
  }
  return undefined;
}

export function classify(error: unknown): Outcome {
  if (!(error instanceof Error)) return 'failure';
  if (error.name === 'AbortError' || /^(cancelled|aborted|canceled)$/i.test(error.message)) return 'cancelled';
  if (error.name === 'TimeoutError' || /timed? ?out|timeout/i.test(error.message)) return 'timeout';
  if (/permission denied|user denied|rejected by user/i.test(error.message)) return 'denied';
  return 'failure';
}

export function reportFailure(
  operation: Action,
  outcome: Outcome,
  options: { error?: unknown; process?: 'main' | 'runner'; failure?: Failure } = {},
): void {
  const { error, process = 'main' } = options;
  const rejectedSend = operation === 'send' && process === 'main';
  if (rejectedSend && outcome === 'denied') {
    broadcastHostEvent('chat.sendFailed', { reason: 'denied', report: null });
  }
  if (outcome !== 'failure' && outcome !== 'timeout') return;
  const code = error instanceof Error && 'code' in error ? error.code : null;
  const message = error instanceof Error ? error.message : '';
  const offline = code === 'not-connected' || code === 'no-workspace' || /not connected to a runner/i.test(message);
  const auth = /unauthorized|authentication failed|invalid api key|\b401\b/i.test(message);
  const network = outcome === 'timeout' || /ECONN|ENOTFOUND|network error|fetch failed/i.test(message);
  const category = auth || operation === 'setup' ? 'configuration' : network ? 'network'
    : operation === 'send' && !offline ? 'provider' : 'application';
  const stable = offline ? 'RUNNER_NOT_CONNECTED' : auth ? 'PROVIDER_AUTH_FAILED'
    : operation === 'send' && outcome === 'timeout' ? 'MODEL_RESPONSE_TIMEOUT' : failures[operation] ?? 'IPC_COMMAND_FAILED';
  const reason = code === 'no-workspace' ? 'workspace' : offline ? 'disconnected' : auth ? 'auth'
    : outcome === 'timeout' ? 'timeout' : network ? 'network' : 'other';
  let failure = options.failure ?? systemFailure(error);
  if (offline || operation === 'runner_disconnected') {
    failure = {
      source: 'connection',
      cause: operation === 'runner_disconnected' ? 'link_closed'
        : code === 'no-workspace' ? 'no_workspace' : 'not_connected',
    };
  }
  void captureError(
    { name: 'OperationError', code: stable, stack: error instanceof Error ? error.stack : undefined },
    process,
    {
      category, failure,
      onPrepared: rejectedSend ? (report) => broadcastHostEvent('chat.sendFailed', { reason, report }) : undefined,
    },
  );
}

function resultOf(operation: Action, value: unknown): Outcome {
  if (operation === 'dictate' && typeof value === 'string' && !value.trim()) return 'unknown';
  // The CLI install answers with npm's exit code.
  if (operation === 'cli_install' && typeof value === 'number') return value === 0 ? 'success' : 'failure';
  if (typeof value !== 'object' || value === null) return 'success';
  if (operation === 'update_check' && 'error' in value && value.error) return 'failure';
  if ('ok' in value && value.ok === false) return 'failure';
  if ('status' in value) {
    if (value.status === 'failed' || value.status === 'error') return 'failure';
    if (value.status === 'cancelled' || value.status === 'denied') return value.status;
    if (value.status === 'paused') return 'unknown';
  }
  return 'success';
}

export async function instrument<T>(channel: IpcCommandName, input: unknown, run: () => Promise<T>): Promise<T> {
  let operation = commands[channel];
  if (!operation || channel === 'session.runTurn' && input && typeof input === 'object'
    && 'visibility' in input && input.visibility === 'background') return run();
  if (operation === 'workflow_create' && input && typeof input === 'object' && 'previousName' in input && input.previousName) {
    operation = 'workflow_edit';
  }
  const grant = consentAtStart();
  const start = performance.now();
  if (operation !== 'send') action(operation, 'started');
  try {
    const value = await run();
    if (operation === 'send') return value; // The live stream owns the final result.
    const duration = elapsedMs(start);
    const outcome = resultOf(operation, value);
    if (grant.features()) action(operation, outcome, duration);
    else recordDiagnosticStep(operation, outcome);
    reportFailure(operation, outcome);
    if (operation === 'update_check' && grant.features() && value && typeof value === 'object'
        && 'available' in value && value.available === true) action('update_available', 'success');
    if ((operation === 'node_install' || operation === 'cli_install') && grant.basic()) {
      await recordSetupResult(operation === 'node_install' ? 'node' : 'cli', outcome === 'success' ? 'success' : 'failure', duration);
    }
    // Saving a key comes before connecting the provider: only the connection counts as the step.
    if (channel === 'onboarding.provisionProvider' && grant.basic() && outcome === 'success') {
      await observe({ kind:'setup', step:'provider' });
      if (input && typeof input === 'object' && 'model' in input && input.model) void observe({ kind:'setup', step:'model' });
    }
    if (!grant.features()) return value;
    if (operation === 'workflow_run') await recordFeatureUsed('workflow_run');
    if (operation === 'dictate' || operation === 'call') await recordFeatureUsed('voice');
    if (operation === 'dictate') timing('transcription', duration);
    if (operation === 'chat_open') timing('chat_open', duration);
    return value;
  } catch (error) {
    const outcome = classify(error);
    if (grant.features()) action(operation, outcome, elapsedMs(start));
    else recordDiagnosticStep(operation, outcome);
    reportFailure(operation, outcome, { error });
    if (operation === 'send' && grant.basic()) void recordMeasurement({ name: 'desktop_task', data: { outcome } });
    if ((operation === 'node_install' || operation === 'cli_install') && grant.basic()) {
      await recordSetupResult(operation === 'node_install' ? 'node' : 'cli', 'failure', elapsedMs(start));
    }
    throw error;
  }
}

/**
 * The runtime (`node`) or the CLI and its extensions (`cli`) a launch prepared by itself:
 * counted in analytics once the person agrees, and a failure reported like any other.
 */
export function recordInstallResult(step: 'node' | 'cli', outcome: 'success' | 'failure', durationMs: number, error?: unknown): void {
  void recordSetupResult(step, outcome, durationMs);
  if (outcome === 'failure') reportFailure(step === 'node' ? 'node_install' : 'cli_install', 'failure', { error });
}
