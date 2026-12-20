import { z } from 'zod/v3';
import { actions, views, outcomes, measurements } from './measurements.js';

export const symptoms = ['unresponsive', 'broken', 'error', 'slow', 'missing', 'other'] as const;
const input = z.object({
  area: z.enum(views),
  symptom: z.enum(symptoms),
  note: z.string().max(500).optional(),
}).strict();
export type Feedback = z.infer<typeof input>;
export const feedbackInput = input;

export function maskNote(text: string): string {
  return text.replace(/(?:https?:\/\/|file:\/\/|[a-z]:[\\/]|(?<![^\s("\x27])(?:[.~]{0,2}\/|\\\\))[^\n]*/gi, '[redacted]')
    .replace(/[^\s@]+@[^\s@]+/g, '[redacted]')
    .replace(/(?:\b(?:bearer|authorization\s*:\s*basic)\s+|(?:password|hasło|token|secret|api[ _-]?key)\s*[:=]\s*|sk-|gh[pousr]_|github_pat_|xox[bpa]-)\S+/gi, '[redacted]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[redacted]')
    .replace(/(?:\+\d{1,3}[ -]?)?(?:\d[ ()-]?){8,14}\d\b/g, '[redacted]')
    .replace(/[\w/+_-]{32,}={0,2}/g, '[redacted]').trim();
}

export const feedbackSchema = input.refine((value) => !value.note || maskNote(value.note) === value.note);
const exitCode = z.number().int().min(-2147483648).max(4294967295);
export const runnerSignal = z.enum([
  'SIGKILL', 'SIGSEGV', 'SIGABRT', 'SIGTERM', 'SIGINT', 'SIGILL', 'SIGBUS', 'SIGTRAP',
  'SIGFPE', 'SIGHUP', 'SIGQUIT', 'SIGPIPE', 'SIGXCPU', 'SIGXFSZ', 'SIGSYS', 'other',
]);
export const rendererReason = z.enum([
  'oom', 'killed', 'crashed', 'abnormal-exit', 'launch-failed', 'integrity-failure', 'memory-eviction',
]);
export const validationField = z.enum(['command', 'timeoutMs', 'url', 'text', 'key', 'action', 'uid']);
export const validationType = z.enum(['string', 'number', 'boolean', 'object', 'array', 'null', 'undefined', 'integer']);
export const validationRule = z.enum(['type', 'required', 'range', 'schema']);
/** Machine codes a failed Computer Use step names; the ones a grant blocks never reach a report. */
export const toolErrorCode = z.enum([
  'app_not_found', 'ambiguous_app', 'not_frontmost', 'target_blocked', 'hit_test_mismatch', 'point_outside_frame',
  'screen_changed', 'stale_state', 'no_state', 'unsupported_action', 'canvas', 'would_replace_content',
  'no_progress', 'invalid_key', 'timeout', 'helper_failed', 'page_loading',
]);
/** System error codes worth telling apart; anything else is `other`. */
export const systemErrorCode = z.enum([
  'EISDIR', 'ENOTDIR', 'ENOENT', 'EACCES', 'EPERM', 'EEXIST', 'ENOSPC', 'EROFS', 'EBUSY', 'EMFILE', 'ENOTEMPTY',
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE', 'other',
]);
/** The system call that failed, when the error names one. */
export const systemCall = z.enum([
  'open', 'read', 'write', 'mkdir', 'rename', 'unlink', 'rmdir', 'stat', 'lstat', 'readdir', 'copyfile',
  'chmod', 'spawn', 'connect', 'getaddrinfo', 'other',
]);
const runnerPhase = z.enum(['spawning', 'adopting', 'attaching', 'connected', 'reconnecting', 'other']);
const failureSchema = z.union([
  // `uptimeMs`: how long the runner had run. A kill moments after start and one after hours differ.
  z.object({
    source: z.literal('runner'), cause: z.literal('signal'), signal: runnerSignal, phase: runnerPhase,
    uptimeMs: z.number().int().min(0).max(86_400_000).optional(),
  }).strict(),
  z.object({
    source: z.literal('runner'), cause: z.literal('exit'), exitCode, phase: runnerPhase,
    uptimeMs: z.number().int().min(0).max(86_400_000).optional(),
  }).strict(),
  z.object({
    source: z.literal('renderer'), cause: rendererReason, exitCode,
    phase: z.enum(['loading', 'ready', 'unresponsive']),
  }).strict(),
  z.object({
    source: z.literal('connection'), cause: z.enum(['no_workspace', 'not_connected', 'link_closed']),
  }).strict(),
  z.object({
    source: z.literal('tool'), cause: z.enum(['invalid_input', 'invalid_output', 'timeout', 'failed']),
    operation: measurements.desktop_tool.shape.operation, rule: validationRule.optional(),
    field: validationField.optional(), expected: validationType.optional(), received: validationType.optional(),
    code: toolErrorCode.optional(),
  }).strict(),
  // An operation the operating system refused, such as writing to a folder (`EISDIR`).
  z.object({
    source: z.literal('system'), cause: systemErrorCode, syscall: systemCall.optional(),
  }).strict(),
]);
export type Failure = z.infer<typeof failureSchema>;

/** Shared by local suppression and remote grouping. No free text or timestamps. */
export function failureKey(failure: Failure): string {
  switch (failure.source) {
    case 'tool':
      return [failure.cause, failure.operation, failure.field, failure.rule, failure.expected, failure.received, failure.code].join('/');
    case 'runner':
      return [failure.cause, failure.cause === 'exit' ? failure.exitCode : failure.signal].join('/');
    case 'renderer':
      return [failure.cause, failure.exitCode].join('/');
    case 'connection':
      return failure.cause;
    case 'system':
      return [failure.cause, failure.syscall].join('/');
  }
}

export const diagnosticSchema = z.object({
  version: z.literal(2),
  failure: failureSchema.optional(),
  category: z.enum(['application', 'configuration', 'provider', 'network', 'manual']),
  state: z.object({
    view: z.enum(views), workspaceCount: z.number().int().min(0).max(10000).optional(),
    targetConnected: z.boolean().optional(), connected: z.boolean().optional(), hasWorkspace: z.boolean().optional(), streaming: z.boolean().optional(),
    hasAttachments: z.boolean().optional(), lastAction: z.enum(actions).optional(),
  }).strict(),
  steps: z.array(z.object({
    action: z.enum(actions), ageMs: z.number().int().min(0).max(300000),
    view: z.enum(views).optional(), outcome: z.enum(outcomes).optional(),
  }).strict()).max(50),
}).strict();
export type Diagnostic = z.infer<typeof diagnosticSchema>;

const types = new Set([
  'Error','TypeError','RangeError','ReferenceError','SyntaxError','URIError','EvalError','SystemError',
  'AggregateError','TimeoutError','OperationError','UserFeedback','RendererGone','RunnerGone','render-process-gone','crash',
]);
const codes = new Set([
  'RUNNER_NOT_CONNECTED','WORKSPACE_INIT_FAILED','WORKSPACE_DELETE_FAILED','PROVIDER_AUTH_FAILED',
  'PROVIDER_SETUP_FAILED','MODEL_RESPONSE_TIMEOUT','MODEL_RESPONSE_FAILED','BROWSER_NAVIGATION_FAILED',
  'TERMINAL_EXECUTION_FAILED','COMPUTER_ACTION_FAILED','VOICE_TRANSCRIPTION_FAILED','VOICE_CALL_FAILED',
  'VOICE_SYNTHESIS_FAILED','WORKFLOW_EXECUTION_FAILED','UPDATE_INSTALL_FAILED','IPC_COMMAND_FAILED',
  'RENDERER_UNHANDLED','RUNTIME_INSTALL_FAILED','CLI_INSTALL_FAILED','ENOENT','E_CHAT','EACCES','ECONNRESET','ETIMEDOUT','ENOSPC','EPERM',
  'oom','killed','crashed','abnormal-exit','launch-failed','integrity-failure','memory-eviction',
  'SIGKILL','SIGSEGV','SIGABRT','SIGTERM',
]);
export const knownErrorType = (name: string): boolean => types.has(name);
export const knownErrorCode = (code: string): boolean => codes.has(code) || /^-?\d{1,3}$/.test(code);
