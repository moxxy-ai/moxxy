import { z } from 'zod/v3';
import { actions, views, outcomes } from './measurements.js';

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
export const diagnosticSchema = z.object({
  version: z.literal(2),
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
  'RENDERER_UNHANDLED','ENOENT','E_CHAT','EACCES','ECONNRESET','ETIMEDOUT','ENOSPC','EPERM',
  'oom','killed','crashed','abnormal-exit','launch-failed','integrity-failure','memory-eviction',
  'SIGKILL','SIGSEGV','SIGABRT','SIGTERM',
]);
export const knownErrorType = (name: string): boolean => types.has(name);
export const knownErrorCode = (code: string): boolean => codes.has(code) || /^-?\d{1,3}$/.test(code);
