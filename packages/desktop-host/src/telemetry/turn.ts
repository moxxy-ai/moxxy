import { toolErrorCode, validationField, validationType, validationRule, type Failure } from '@moxxy/desktop-ipc-contract/error-report';
import { efforts, models, providers, type Measurement, type Outcome } from '@moxxy/desktop-ipc-contract/telemetry';
import type { SessionInfo, UserPromptAttachment } from '@moxxy/sdk';
import { consentAtStart, recordFeatureUsed, recordMeasurement, recordTaskCompleted } from './analytics';
import { recordDiagnosticStep } from './error-reports';
import { action, elapsedMs, observe, reportFailure, timing } from './observe';

type Tool = Extract<Measurement, {name: 'desktop_tool'}>['data'];
type Operation = Tool['operation'];
type Model = Extract<Measurement, {name: 'desktop_model'}>['data'];
type Info = Pick<SessionInfo, 'activeProvider' | 'defaultModel' | 'reasoningEffort'> & Partial<Pick<SessionInfo, 'providers'>>;

const browser = new Map<string, Operation>([
  ['browser_navigate','navigate'], ['browser_history','navigate'], ['browser_snapshot','read'], ['browser_find','read'],
  ['browser_capture','capture'], ['browser_click','click'], ['browser_key','key'], ['browser_type','type'],
  ['browser_scroll','scroll'], ['browser_batch','run'], ['browser_run','run'], ['browser_tabs','navigate'],
  ['browser_select','click'], ['browser_hover','other'], ['browser_wait','other'], ['browser_upload','other'],
  ['browser_dialog','other'], ['browser_point','click'], ['browser_await_human','other'], ['browser_allow_site','other'],
  ['browser_diagnostics','read'], ['browser_viewport','other'],
]);
const computer = new Map<string, Operation>([
  ['computer_click','click'], ['computer_drag','other'], ['computer_get_app_state','read'], ['computer_list_apps','read'],
  ['computer_perform_secondary_action','other'], ['computer_press_key','key'], ['computer_scroll','scroll'],
  ['computer_set_value','type'], ['computer_type_text','type'], ['computer_zoom','capture'], ['computer_run','run'],
  ['computer_request_access','other'], ['computer_status','read'], ['computer_access','read'],
]);

// Computer Use steps the person's grants or the system stopped: Computer Use did its job.
const blocked = new Set([
  'app_not_allowed', 'tier_insufficient', 'permissions_not_granted', 'permissions_pending', 'screen_locked',
  'system_key_combo', 'clipboard_not_granted', 'own_window', 'protected_path',
]);
const stoppedByPerson = new Set(['user_stopped', 'user_intervened']);

/** How a failed tool call ended, from its result's kind and, for Computer Use, its machine code. */
function failedOutcome(tool: Tool['tool'], error: unknown): Outcome {
  const kind = error && typeof error === 'object' && 'kind' in error ? error.kind : undefined;
  if (kind === 'denied' || kind === 'timeout') return kind;
  if (kind === 'aborted') return 'cancelled';
  const code = errorCode(error);
  if (tool === 'computer' && code && blocked.has(code)) return 'denied';
  if (tool === 'computer' && code && stoppedByPerson.has(code)) return 'cancelled';
  return 'failure';
}

const errorCode = (error: unknown): string | undefined =>
  error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : undefined;

function approved(name: string): Pick<Tool,'tool'|'operation'> | undefined {
  if (name === 'Bash') return { tool: 'bash', operation: 'run' };
  if (name === 'terminal') return { tool: 'terminal', operation: 'run' };
  const page = browser.get(name);
  if (page) return { tool: 'browser', operation: page };
  const native = computer.get(name);
  if (native) return { tool: 'computer', operation: native };
  return undefined;
}

// Tool results may come from older runners and third-party plugins. Never copy
// the validation object or infer a cause from a tool's free-form message.
function toolFailure(operation: Operation, outcome: Outcome, error: unknown): Failure {
  const base = { source: 'tool', operation } as const;
  if (outcome === 'timeout') return { ...base, cause: 'timeout' };
  const issue = error && typeof error === 'object' && 'validation' in error ? error.validation : null;
  if (!issue || typeof issue !== 'object' || !('stage' in issue)
    || (issue.stage !== 'input' && issue.stage !== 'output')) {
    const code = toolErrorCode.safeParse(errorCode(error));
    return { ...base, cause: 'failed', ...(code.success ? { code: code.data } : {}) };
  }
  const field = validationField.safeParse('field' in issue ? issue.field : undefined);
  const rule = validationRule.safeParse('rule' in issue ? issue.rule : undefined);
  const expected = validationType.safeParse('expected' in issue ? issue.expected : undefined);
  const received = validationType.safeParse('received' in issue ? issue.received : undefined);
  return {
    ...base, cause: issue.stage === 'input' ? 'invalid_input' : 'invalid_output',
    ...(field.success ? { field: field.data } : {}),
    ...(rule.success ? { rule: rule.data } : {}),
    ...(expected.success ? { expected: expected.data } : {}),
    ...(received.success ? { received: received.data } : {}),
  };
}

const agentConnections: Partial<Record<Model['provider'], Model['connection']>> = {
  'claude-code': 'agent_sdk', 'codex-agent': 'app_server', opencode: 'acp', antigravity: 'acp',
};

function modelDetails(info: Info, override?: string, request?: Signal): Omit<Model, 'outcome'> {
  const name = request ? request.provider : info.activeProvider;
  const provider = providers.find(p => p === name) ?? 'custom';
  const selected = request ? request.model : override ?? info.defaultModel;
  const model = provider === 'custom' ? 'custom' : models.find(m => m === selected) ?? 'custom';
  const effort = info.reasoningEffort === null ? 'off' : efforts.find(e => e === info.reasoningEffort) ?? 'unknown';
  const definition = request && info.providers?.find(p => p.name === name);
  const engine = request?.harness;
  const harness = engine === 'moxxy' || engine === 'external_agent' ? engine
    : !definition ? 'unknown' : definition.agentName ? 'external_agent' : 'moxxy';
  const connection = harness === 'external_agent' ? agentConnections[provider] ?? 'unknown'
    : harness === 'unknown' ? 'unknown' : provider === 'local' ? 'local' : 'api';
  // An external agent can use a different credential than its plugin's sign-in screen suggests.
  const direct = request?.requestAuthKind;
  const authKind = harness === 'external_agent' ? 'agent-managed'
    : !definition || provider === 'custom' || provider === 'local' ? 'unknown'
    : direct === 'api-key' || direct === 'oauth' ? direct
    : provider === 'anthropic' ? 'unknown' : definition.authKind;
  const family = model.startsWith('gpt-') ? 'gpt' : model.startsWith('claude-') ? 'claude'
    : model.startsWith('gemini-') ? 'gemini' : model.startsWith('grok-') ? 'grok' : 'custom';
  return { provider, model, effort, family, harness, connection, authKind };
}

interface Signal {
  type: string;
  turnId: string;
  callId?: string;
  provider?: unknown;
  harness?: unknown;
  requestAuthKind?: unknown;
  model?: unknown;
  executedBy?: unknown;
  name?: unknown;
  input?: unknown;
  ok?: boolean;
  error?: unknown;
}

// The async stream is scoped to one live, foreground Desktop turn. Never fold the mirrored transcript.
export function trackTurn(id: string, info: Info, override?: string) {
  const start = performance.now();
  const grant = consentAtStart();
  const memory = new Map<string, 'memory_use' | 'memory_enable'>();
  let details = modelDetails(info, override);
  let requested = false;
  const seen = new Set<string>();
  const calls = new Map<string, Pick<Tool, 'tool' | 'operation'> & { start: number }>();
  // One entry per tool, operation and outcome; sent as one event each when the turn ends.
  const totals = new Map<string, Tool & { count: number }>();
  let firstTokenMs: number | undefined;
  action('send', 'started');
  void observe({ kind:'setup', step:'message' });

  function complete(callId: string, outcome: Outcome, error?: unknown) {
    const call = calls.get(callId);
    if (!call) return;
    calls.delete(callId);
    const { tool, operation } = call;
    recordDiagnosticStep(tool, outcome);
    const key = `${tool}/${operation}/${outcome}`;
    const total = totals.get(key) ?? { tool, operation, outcome, durationMs: 0, count: 0 };
    totals.set(key, { ...total, count: total.count + 1, durationMs: Math.min(86_400_000, total.durationMs + elapsedMs(call.start)) });
    if (outcome === 'timeout' || outcome === 'failure') {
      reportFailure(tool, outcome, { process: 'runner', failure: toolFailure(operation, outcome, error) });
    }
  }

  function event(signal: Signal) {
    if (signal.turnId !== id || signal.executedBy === 'provider') return;
    if (!requested && signal.type === 'provider_request') {
      details = modelDetails(info, override, signal);
      requested = true;
    }
    if (firstTokenMs === undefined && signal.type === 'assistant_chunk') {
      firstTokenMs = elapsedMs(start);
      if (grant.features()) timing('first_token', firstTokenMs);
    }
    if (grant.features() && signal.type === 'skill_invoked') action('skill_use','success');
    if (grant.features() && signal.type === 'skill_created') action('skill_install','success');
    const key = signal.callId;
    if (!key) return;
    if (signal.type === 'tool_call_requested' && typeof signal.name === 'string') {
      if (seen.has(key)) return;
      seen.add(key);
      if (['memory_save','memory_recall','memory_list','memory_update','memory_forget','memory_update_user_model'].includes(signal.name)) {
        memory.set(key, 'memory_use');
      }
      const input = signal.input;
      if (signal.name === 'enable_plugin' && input && typeof input === 'object' && 'packageName' in input
        && input.packageName === '@moxxy/plugin-memory') {
        memory.set(key, 'memory_enable');
      }
      const tool = approved(signal.name);
      if (!tool) return;
      calls.set(key, { ...tool, start: performance.now() });
      recordDiagnosticStep(tool.tool, 'started');
    }
    const pending = calls.get(key);
    const feature = memory.get(key);
    if (feature && (signal.type === 'tool_call_denied' || signal.type === 'tool_result')) {
      memory.delete(key);
      if (grant.features()) action(feature, signal.type === 'tool_call_denied' ? 'denied' : signal.ok ? 'success' : 'failure');
    }
    if (!pending) return;
    if (signal.type === 'tool_call_approved') pending.start = performance.now();
    if (signal.type === 'tool_call_denied') complete(key, 'denied');
    if (signal.type === 'tool_result') complete(key, signal.ok ? 'success' : failedOutcome(pending.tool, signal.error), signal.error);
  }

  function attachments(items: ReadonlyArray<UserPromptAttachment>) {
    if (!grant.features() || items.length === 0) return;
    void recordFeatureUsed('attachment');
    for (const category of ['image','audio','document','file'] as const) {
      const count = items.filter(item => item.kind === category || (item.kind === 'stdin' && category === 'file')).length;
      if (count) void recordMeasurement({ name:'desktop_attachment', data: { category, count: Math.min(count, 100) } });
    }
  }

  function finish(outcome: Outcome, error?: unknown) {
    for (const key of calls.keys()) complete(key, outcome === 'cancelled' ? 'cancelled' : 'unknown');
    if (grant.features()) for (const data of totals.values()) void recordMeasurement({ name: 'desktop_tool', data });
    totals.clear();
    const durationMs = elapsedMs(start);
    if (grant.features()) {
      action('send', outcome, durationMs);
      void recordMeasurement({ name:'desktop_model', data: { ...details, outcome, durationMs, firstTokenMs } });
      timing('task', durationMs);
    } else recordDiagnosticStep('send', outcome);
    reportFailure('send', outcome, { process: 'runner', error });
    if (!grant.basic()) return;
    void recordMeasurement({ name:'desktop_task', data: { outcome } });
    if (outcome === 'success') {
      void observe({ kind: 'setup', step: 'reply' });
      void recordTaskCompleted();
    }
  }
  return { event, finish, attachments };
}
