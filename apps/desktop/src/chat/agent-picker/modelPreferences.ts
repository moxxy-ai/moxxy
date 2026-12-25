import { api, chatStore } from '@moxxy/client-core';
import { z } from 'zod/v3';

const STORAGE_KEY = 'moxxy.model-preferences.v1';

const preferenceSchema = z.object({
  version: z.literal(1),
  selections: z.array(z.object({
    workspaceId: z.string().min(1).max(512),
    provider: z.string().min(1).max(128),
    model: z.string().min(1).max(256),
    contextWindow: z.number().int().positive().max(10_000_000).optional(),
  }).strict()).max(10_000),
}).strict();

type ModelPreferences = z.infer<typeof preferenceSchema>;

function readPreferences(): ModelPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { version: 1, selections: [] };
    const parsed = preferenceSchema.safeParse(JSON.parse(raw) as unknown);
    return parsed.success ? parsed.data : { version: 1, selections: [] };
  } catch {
    return { version: 1, selections: [] };
  }
}

export function getModelPreference(workspaceId: string, provider: string): string | null {
  const matches = readPreferences().selections.filter(
    (entry) => entry.workspaceId === workspaceId && entry.provider === provider,
  );
  return matches.at(-1)?.model ?? null;
}

export function getModelContextWindowPreference(workspaceId: string, provider: string): number | null {
  const matches = readPreferences().selections.filter(
    (entry) => entry.workspaceId === workspaceId && entry.provider === provider,
  );
  return matches.at(-1)?.contextWindow ?? null;
}

/** Make the model last picked in this chat for `provider` the one its next turn runs on. */
export async function applyModelPreference(workspaceId: string, provider: string): Promise<void> {
  const model = getModelPreference(workspaceId, provider);
  const contextWindow = getModelContextWindowPreference(workspaceId, provider);
  if (
    chatStore.getModel(workspaceId) === model
    && chatStore.getModelContextWindow(workspaceId) === contextWindow
  ) return;
  chatStore.setModel(workspaceId, model, contextWindow);
  await api().invoke('session.setModel', { workspaceId, model, contextWindow }).catch(() => undefined);
}

export function setModelPreference(
  workspaceId: string,
  provider: string,
  model: string | null,
  contextWindow?: number | null,
): void {
  try {
    const current = readPreferences();
    const selections = current.selections.filter(
      (entry) => entry.workspaceId !== workspaceId || entry.provider !== provider,
    );
    if (model) {
      selections.push({
        workspaceId,
        provider,
        model,
        ...(contextWindow != null ? { contextWindow } : {}),
      });
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, selections }));
  } catch {
    // Best effort: the active in-memory selection still works when storage is
    // unavailable (private mode, full quota, or a locked-down web surface).
  }
}
