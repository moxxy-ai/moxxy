import { efforts, models, providers, type Measurement, type Outcome } from '@moxxy/desktop-ipc-contract/telemetry';
import type { SessionInfo, UserPromptAttachment } from '@moxxy/sdk';
import { consentAtStart, recordFeatureUsed, recordMeasurement, recordTaskCompleted } from './analytics';
import { recordDiagnosticStep } from './error-reports';
import { action, elapsedMs, observe, reportFailure, timing } from './observe';

type Tool = Extract<Measurement, {name: 'desktop_tool'}>['data'];
type Operation = Tool['operation'];
type Model = Extract<Measurement, {name: 'desktop_model'}>['data'];
type Info = Pick<SessionInfo, 'activeProvider' | 'defaultModel' | 'reasoningEffort'>;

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

function approved(name: string): Pick<Tool,'tool'|'operation'> | undefined {
  if (name === 'Bash') return { tool: 'bash', operation: 'run' };
  if (name === 'terminal') return { tool: 'terminal', operation: 'run' };
  const page = browser.get(name);
  if (page) return { tool: 'browser', operation: page };
  const native = computer.get(name);
  if (native) return { tool: 'computer', operation: native };
  return undefined;
}

function modelDetails(info: Info, override?: string): Omit<Model, 'outcome'> {
  const provider = providers.find(p => p === info.activeProvider) ?? 'custom';
  const model = provider === 'custom' ? 'custom' : models.find(m => m === (override ?? info.defaultModel)) ?? 'custom';
  const effort = efforts.find(e => e === info.reasoningEffort) ?? 'default';
  const family = model.startsWith('gpt-') ? 'gpt' : model.startsWith('claude-') ? 'claude'
    : model.startsWith('gemini-') ? 'gemini' : 'custom';
  return { provider, model, effort, family };
}

interface Signal {
  type: string;
  turnId: string;
  callId?: string;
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
  const details = modelDetails(info, override);
  const seen = new Set<string>();
  const calls = new Map<string, Pick<Tool, 'tool' | 'operation'> & { start: number }>();
  let firstTokenMs: number | undefined;
  action('send', 'started');
  void observe({ kind:'setup', step:'message' });

  function complete(callId: string, outcome: Outcome) {
    const call = calls.get(callId);
    if (!call) return;
    calls.delete(callId);
    const { tool, operation } = call;
    recordDiagnosticStep(tool, outcome);
    if (grant.features()) void recordMeasurement({ name:'desktop_tool', data: { tool, operation, outcome, durationMs: elapsedMs(call.start) } });
    reportFailure(tool, outcome, undefined, true);
  }

  function event(signal: Signal) {
    if (signal.turnId !== id || signal.executedBy === 'provider') return;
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
    if (signal.type === 'tool_result') {
      const error = signal.error;
      const kind = error && typeof error === 'object' && 'kind' in error ? error.kind : undefined;
      complete(key, signal.ok ? 'success' : kind === 'denied' || kind === 'timeout' ? kind : kind === 'aborted' ? 'cancelled' : 'failure');
    }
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
    const durationMs = elapsedMs(start);
    if (grant.features()) {
      action('send', outcome, durationMs);
      void recordMeasurement({ name:'desktop_model', data: { ...details, outcome, durationMs, firstTokenMs } });
      timing('task', durationMs);
    } else recordDiagnosticStep('send', outcome);
    reportFailure('send', outcome, error, true);
    if (!grant.basic()) return;
    void recordMeasurement({ name:'desktop_task', data: { outcome } });
    if (outcome === 'success') {
      void observe({ kind: 'setup', step: 'reply' });
      void recordTaskCompleted();
    }
  }
  return { event, finish, attachments };
}
