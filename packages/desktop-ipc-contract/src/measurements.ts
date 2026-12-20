import { z } from 'zod/v3';

export const views = [
  'chat', 'extensions', 'automations', 'apps', 'channels', 'settings', 'onboarding',
  'providers', 'voice', 'jev', 'vault', 'analytics', 'preferences', 'mcp', 'skills',
  'workflows', 'schedules', 'webhooks', 'browser', 'terminal', 'files', 'diff', 'memory', 'updates',
] as const;
export type View = typeof views[number];

export const actions = [
  'chat_create', 'chat_delete', 'send', 'regenerate', 'cancel', 'workspace_create', 'workspace_delete',
  'workspace_switch', 'workflow_create', 'workflow_edit', 'workflow_run', 'schedule_create', 'schedule_run',
  'automation_open', 'workflow_configure', 'schedule_configure', 'skill_install', 'skill_use', 'mcp_configure', 'memory_enable', 'memory_use',
  'dictate', 'call', 'read_aloud', 'channel_setup', 'channel_use', 'palette_open', 'palette_select',
  'update_check', 'update_available', 'update_install', 'chat_open', 'model_change', 'runner_connected', 'runner_disconnected',
  'browser', 'terminal', 'bash', 'computer', 'view', 'ipc', 'launch', 'attach', 'setup',
  'node_install', 'cli_install',
] as const;
export type Action = typeof actions[number];
export const outcomes = ['started', 'success', 'failure', 'timeout', 'cancelled', 'denied', 'unknown'] as const;
export type Outcome = typeof outcomes[number];
export const providers = ['openai', 'anthropic', 'codex-agent', 'claude-code', 'opencode', 'agy', 'gemini', 'grok', 'antigravity', 'google', 'xai', 'zai', 'zai-coding-plan', 'local', 'custom'] as const;
export const models = [
  'gpt-5.6-luna', 'gpt-5.6-sol', 'gpt-6-astra', 'gpt-6-luna', 'gpt-6-sol',
  'claude-haiku-4-5', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-sonnet-5-5',
  'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro',
  'grok-3', 'grok-3-mini', 'grok-4', 'grok-4-fast', 'grok-4.3', 'grok-code-fast-1',
  'gpt-4.1', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.3-astra', 'gpt-5.6-terra',
  'gpt-5.5', 'gpt-5.4', 'claude-haiku-5-5', 'claude-sonnet-4-6', 'claude-opus-4-6',
  'claude-opus-4-7', 'claude-opus-4-8', 'gemini-3-pro', 'gemini-3-flash', 'custom',
] as const;
export const efforts = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'default', 'off', 'unknown'] as const;
export const setupSteps = ['begin', 'node', 'cli', 'start', 'provider', 'model', 'complete', 'skip', 'message', 'reply'] as const;
export const metrics = ['startup', 'runner', 'first_token', 'task', 'transcription', 'chat_open', 'long_task'] as const;
const ms = z.number().int().min(0).max(86_400_000);
const view = z.enum(views);
const outcome = z.enum(outcomes);
const category = z.enum(['command', 'place']).optional();
const model = {
  // Early v2 clients did not yet distinguish execution from sign-in.
  harness: z.enum(['moxxy', 'external_agent', 'unknown']).optional(),
  connection: z.enum(['api', 'agent_sdk', 'app_server', 'acp', 'local', 'unknown']).optional(),
  authKind: z.enum(['api-key', 'oauth', 'agent-managed', 'unknown']).optional(),
  provider: z.enum(providers), model: z.enum(models), effort: z.enum(efforts),
  family: z.enum(['gpt', 'claude', 'gemini', 'grok', 'custom']),
};
const empty = z.object({}).strict();
export const measurements = {
  desktop_launch: empty,
  desktop_session: empty,
  desktop_active_time: z.object({ durationMs: ms.max(60000) }).strict(),
  desktop_activation: empty,
  desktop_task: z.object({ outcome }).strict(),
  // `outcome` and `durationMs` come with the steps that install something (node, cli).
  desktop_setup: z.object({
    step: z.enum(setupSteps), outcome: z.enum(['success', 'failure']).optional(), durationMs: ms.optional(),
  }).strict(),
  desktop_view: z.object({ view }).strict(),
  desktop_action: z.object({ action: z.enum(actions), outcome, category, durationMs: ms.optional() }).strict(),
  desktop_model: z.object({ ...model, outcome, durationMs: ms.optional(), firstTokenMs: ms.optional() }).strict(),
  desktop_performance: z.object({ metric: z.enum(metrics), durationMs: ms }).strict(),
  desktop_attachment: z.object({ category: z.enum(['image', 'audio', 'document', 'file']), count: z.number().int().min(1).max(100) }).strict(),
  desktop_tool: z.object({
    tool: z.enum(['browser', 'terminal', 'bash', 'computer']),
    operation: z.enum(['run', 'navigate', 'click', 'type', 'read', 'capture', 'scroll', 'key', 'other']),
    // One event per tool, operation and outcome in a task: `count` calls taking `durationMs` together.
    // Early v2 clients sent one event per call, without `count`.
    outcome, durationMs: ms, count: z.number().int().min(1).max(100_000).optional(),
  }).strict(),
};
export type MeasurementName = keyof typeof measurements;
export type Measurement = {
  [K in MeasurementName]: { name: K; data: z.infer<typeof measurements[K]> }
}[MeasurementName];

export const observationSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('activity') }).strict(),
  z.object({ kind: z.literal('idle') }).strict(),
  z.object({ kind: z.literal('view'), view }).strict(),
  z.object({ kind: z.literal('long_task'), durationMs: ms }).strict(),
  z.object({ kind: z.literal('setup'), step: z.enum(setupSteps) }).strict(),
  z.object({ kind: z.literal('action'), action: z.enum(['palette_open', 'palette_select', 'automation_open', 'regenerate', 'update_install', 'update_check', 'workflow_configure', 'schedule_configure']), outcome, category }).strict(),
  z.object({ kind: z.literal('startup'), durationMs: ms }).strict(),
  z.object({ kind: z.literal('stream'), streaming: z.boolean() }).strict(),
  z.object({ kind: z.literal('composer'), hasAttachments: z.boolean() }).strict(),
  z.object({ kind: z.literal('state'), workspaceCount: z.number().int().min(0).max(10000), hasWorkspace: z.boolean(),
    connected: z.boolean(), streaming: z.boolean().optional(), hasAttachments: z.boolean().optional() }).strict(),
]);
export type Observation = z.infer<typeof observationSchema>;
