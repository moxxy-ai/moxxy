/**
 * The Gateway's model catalog, as Moxxy needs it.
 *
 * The Gateway publishes every model with its limits and abilities at
 * `GET /v1/models` (public, no key). The picker and harness use the Gateway's
 * descriptors for tool support, context budgets and accepted attachments.
 */
import type { ModelDescriptor, ReasoningEffort } from '@moxxy/sdk';
import type { GatewayModelEntry } from './catalog-entry.js';

export type { GatewayModelEntry };

export const DEFAULT_GATEWAY_BASE_URL = 'https://ai-gateway.vercel.sh/v1';
const CATALOG_TIMEOUT_MS = 10_000;

/** The effort levels the AI SDK's `reasoning` setting accepts, lowest first. */
const EFFORT_ORDER = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
type GatewayEffort = (typeof EFFORT_ORDER)[number];

const FAST_SUFFIX = '-fast';
const BATCH_SUFFIX = '-batch';

function isOfferable(entry: GatewayModelEntry): boolean {
  return entry.type === 'language' && !entry.id.endsWith(BATCH_SUFFIX);
}

/** The `-fast` twin of `id`, when the catalog lists one. */
export function fastTwin(entries: ReadonlyArray<GatewayModelEntry>, id: string): string | undefined {
  const twin = `${id}${FAST_SUFFIX}`;
  return entries.some((e) => e.id === twin) ? twin : undefined;
}

function toDescriptor(entry: GatewayModelEntry, entries: ReadonlyArray<GatewayModelEntry>): ModelDescriptor {
  const input = entry.modalities?.input ?? [];
  const supportsReasoning = entry.tags?.includes('reasoning') === true || (entry.reasoning_options?.length ?? 0) > 0;
  return {
    id: entry.id,
    contextWindow: entry.context_window ?? 0,
    ...(entry.max_tokens ? { maxOutputTokens: entry.max_tokens } : {}),
    supportsTools: entry.tags?.includes('tool-use') ?? false,
    supportsStreaming: true,
    supportsImages: input.includes('image'),
    supportsDocuments: input.includes('pdf'),
    supportsAudio: input.includes('audio'),
    supportsReasoning,
    ...(supportsReasoning ? { reasoningCanDisable: canStopThinking(entry) } : {}),
    supportsFast: fastTwin(entries, entry.id) !== undefined,
  };
}

/**
 * Chat models. Batch-only ids are served separately, and fast mode selects
 * the `-fast` twin from the model's existing entry.
 */
export function toModelCatalog(entries: ReadonlyArray<GatewayModelEntry>): ModelDescriptor[] {
  const ids = new Set(entries.map((e) => e.id));
  return entries
    .filter(isOfferable)
    .filter((e) => !(e.id.endsWith(FAST_SUFFIX) && ids.has(e.id.slice(0, -FAST_SUFFIX.length))))
    .map((e) => toDescriptor(e, entries));
}

/**
 * The effort to send. A model that lists its effort levels gets the closest
 * one at or below the asked level (or the lowest above, when none is below);
 * any other model gets the level as asked and the Gateway maps it.
 */
export function pickReasoningEffort(
  entry: GatewayModelEntry | undefined,
  effort: ReasoningEffort,
): GatewayEffort {
  const offered = entry?.reasoning_options
    ?.find((o) => o.type === 'effort')
    ?.values?.filter((v): v is GatewayEffort => (EFFORT_ORDER as ReadonlyArray<string>).includes(v));
  if (!offered || offered.length === 0 || offered.includes(effort)) return effort;
  const rank = (e: GatewayEffort): number => EFFORT_ORDER.indexOf(e);
  const sorted = [...offered].sort((a, b) => rank(a) - rank(b));
  const below = sorted.filter((e) => rank(e) <= rank(effort));
  return below.at(-1) ?? sorted[0]!;
}

/** The AI SDK's `reasoning` call setting. */
export type GatewayReasoning = GatewayEffort | 'none' | 'provider-default';

/** Whether Moxxy can switch this model's thinking off through the Gateway. */
function canStopThinking(entry: GatewayModelEntry): boolean {
  return (entry.reasoning_options ?? []).some(
    (o) => o.type === 'toggle' || (o.type === 'effort' && (o.values ?? []).includes('none')),
  );
}

/**
 * Moxxy's reasoning switch, as the AI SDK's `reasoning` setting.
 *
 * - off (`undefined` / `false`): `'none'` for a model that can stop thinking;
 *   nothing for a model that always thinks or never does, so the Gateway
 *   keeps its own behaviour instead of refusing the call;
 * - on without a level (`true` / `{}`): the model's own default depth;
 * - on with a level: that level, moved to one the model offers.
 */
export function reasoningSetting(
  entry: GatewayModelEntry | undefined,
  reasoning: { readonly effort?: ReasoningEffort } | boolean | undefined,
): GatewayReasoning | undefined {
  if (reasoning === undefined || reasoning === false) {
    return entry && canStopThinking(entry) ? 'none' : undefined;
  }
  if (reasoning === true || reasoning.effort === undefined) return 'provider-default';
  return pickReasoningEffort(entry, reasoning.effort);
}

function isEntry(value: unknown): value is GatewayModelEntry {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { id?: unknown }).id === 'string' &&
    (value as { id: string }).id.length > 0
  );
}

/** Read the Gateway's public model list. No key is sent: the list is public. */
export async function fetchGatewayCatalog(
  opts: { readonly baseURL?: string; readonly signal?: AbortSignal } = {},
): Promise<GatewayModelEntry[]> {
  const base = (opts.baseURL ?? DEFAULT_GATEWAY_BASE_URL).replace(/\/+$/, '');
  const url = `${base}/models`;
  const timeout = AbortSignal.timeout(CATALOG_TIMEOUT_MS);
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
  });
  if (!res.ok) throw new Error(`GET ${url} → ${res.status} ${res.statusText}`);
  const body = (await res.json()) as { data?: unknown };
  return Array.isArray(body.data) ? body.data.filter(isEntry) : [];
}
