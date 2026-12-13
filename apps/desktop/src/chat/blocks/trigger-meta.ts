import type { TriggerOrigin } from '@moxxy/sdk';
import type { IconName } from '@moxxy/desktop-ui';

const KIND_META: Record<
  TriggerOrigin['kind'],
  { readonly icon: IconName; readonly verb: string; readonly label?: string }
> = {
  webhook: { icon: 'bell', verb: 'received' },
  schedule: { icon: 'rotate', verb: 'fired' },
  workflow: { icon: 'workflow', verb: 'ran' },
  // Mid-turn feedback injected by the ReAct loop's turn-end checkpoint gate
  // (lint report, reviewer verdict) — chip label reads "Checkpoint intervened".
  checkpoint: { icon: 'check', verb: 'intervened' },
  // Voice conversation held while the agent worked — "Voice conversation".
  voice: { icon: 'mic', verb: 'conversation' },
  // A turn the vendor's agent took up by itself (a task it ran in the background finished) — "Agent continued".
  agent: { icon: 'agent', verb: 'continued' },
  // A message from another chat of the workspace, or its answer — "Chat wrote".
  chat: { icon: 'chat', verb: 'wrote' },
  // Every step of a shared work this chat leads is done; the results came in — "Shared work done".
  work: { icon: 'grid', verb: 'done', label: 'Shared work done' },
};

function titleCase(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Icon + label for a trigger marker. Origins come from persisted session logs,
 * which another (newer) build may have written with a kind this build doesn't
 * know — that must degrade to a neutral chip, never crash the chat render.
 */
export function describeTrigger(origin: TriggerOrigin): { readonly icon: IconName; readonly label: string } {
  if (origin.kind === 'work' && origin.analysis) return { icon: 'grid', label: 'Decision' };
  const kind: unknown = origin.kind;
  if (typeof kind !== 'string' || kind.length === 0) return { icon: 'bell', label: 'Trigger' };
  const meta = Object.hasOwn(KIND_META, kind) ? KIND_META[kind as TriggerOrigin['kind']] : undefined;
  if (!meta) return { icon: 'bell', label: `${titleCase(kind)} trigger` };
  return { icon: meta.icon, label: meta.label ?? `${titleCase(kind)} ${meta.verb}` };
}
