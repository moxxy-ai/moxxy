/**
 * Moxxy's conversation → the AI SDK's prompt (`instructions` + `messages`).
 *
 * Shapes follow the AI SDK v7 `ModelMessage` types. Prompt-cache hints from
 * Moxxy's cache strategy become Anthropic `cacheControl` markers on Anthropic
 * models (the AI SDK documents them per message); other vendors on the
 * Gateway cache by themselves.
 */
import type {
  AssistantContent,
  FilePart,
  ImagePart,
  ModelMessage,
  ProviderMetadata,
  SystemModelMessage,
  TextPart,
  ToolResultPart,
} from 'ai';
import type { CacheHint, ContentBlock, ProviderMessage, ProviderRequest } from '@moxxy/sdk';

/** Name this provider's reasoning replay items carry. */
export const REPLAY_PROVIDER = 'ai-gateway';

type ProviderOptions = NonNullable<TextPart['providerOptions']>;

const ANTHROPIC_CACHE: ProviderOptions = { anthropic: { cacheControl: { type: 'ephemeral' } } };

/** Only Anthropic models need markers; the rest cache on their own. */
export function wantsCacheMarkers(model: string): boolean {
  return model.startsWith('anthropic/');
}

export interface GatewayPrompt {
  readonly instructions: SystemModelMessage[];
  readonly messages: ModelMessage[];
  /** The cache strategy asked to cache the tools (applied by the tool mapping). */
  readonly cacheTools: boolean;
}

/** Which kinds of media the chosen model reads, from its Gateway modalities. */
export interface MediaSupport {
  readonly images: boolean;
  readonly documents: boolean;
  readonly audio: boolean;
}

const ALL_MEDIA: MediaSupport = { images: true, documents: true, audio: true };

type PromptRequest = Pick<ProviderRequest, 'model' | 'messages' | 'system' | 'cacheHints'> & {
  /** Media the model cannot read become a short note, so the vendor does not refuse the turn. */
  readonly accepts?: MediaSupport;
};

/** What a reasoning replay item of this provider holds. */
export interface ReasoningReplay {
  readonly text: string;
  readonly providerOptions?: ProviderMetadata;
}

function textOf(blocks: ReadonlyArray<ContentBlock>): string {
  return blocks
    .filter((b): b is Extract<ContentBlock, { type: 'text' }> => b.type === 'text')
    .map((b) => b.text)
    .join('\n\n');
}

function mediaPart(block: ContentBlock): ImagePart | FilePart | undefined {
  switch (block.type) {
    case 'image':
      return { type: 'image', image: block.data, mediaType: block.mediaType };
    case 'document':
      return { type: 'file', data: block.data, mediaType: block.mediaType, ...(block.name ? { filename: block.name } : {}) };
    case 'audio':
      return { type: 'file', data: block.data, mediaType: block.mediaType };
    default:
      return undefined;
  }
}

/** The note sent in place of media the model cannot read; undefined when it can. */
function leftOutNote(block: ContentBlock, accepts: MediaSupport): string | undefined {
  if (block.type === 'image' && !accepts.images) return '[An image was left out: this model reads text only.]';
  if (block.type === 'document' && !accepts.documents) {
    return `[A document${block.name ? ` (${block.name})` : ''} was left out: this model cannot read it.]`;
  }
  if (block.type === 'audio' && !accepts.audio) return '[An audio clip was left out: this model cannot hear it.]';
  return undefined;
}

function userContent(blocks: ReadonlyArray<ContentBlock>, accepts: MediaSupport): Array<TextPart | ImagePart | FilePart> {
  const out: Array<TextPart | ImagePart | FilePart> = [];
  for (const block of blocks) {
    if (block.type === 'text') out.push({ type: 'text', text: block.text });
    else {
      const note = leftOutNote(block, accepts);
      const media = note === undefined ? mediaPart(block) : undefined;
      if (note !== undefined) out.push({ type: 'text', text: note });
      else if (media) out.push(media);
    }
  }
  return out;
}

/** Reasoning this provider produced, one AI SDK part per original part. */
function reasoningParts(block: Extract<ContentBlock, { type: 'reasoning' }>): AssistantContent {
  const own = (block.replayItems ?? []).filter((r) => r.provider === REPLAY_PROVIDER);
  return own.map((r) => {
    const item = r.item as unknown as ReasoningReplay;
    return { type: 'reasoning' as const, text: item.text, ...(item.providerOptions ? { providerOptions: item.providerOptions } : {}) };
  });
}

function assistantContent(blocks: ReadonlyArray<ContentBlock>, toolNames: Map<string, string>): Exclude<AssistantContent, string> {
  const out: Exclude<AssistantContent, string> = [];
  for (const block of blocks) {
    if (block.type === 'text') {
      if (block.text) out.push({ type: 'text', text: block.text });
    } else if (block.type === 'tool_use') {
      toolNames.set(block.id, block.name);
      out.push({ type: 'tool-call', toolCallId: block.id, toolName: block.name, input: block.input });
    } else if (block.type === 'reasoning') {
      // Reasoning from another provider carries signatures this one cannot
      // verify, so it is not replayed.
      out.push(...(reasoningParts(block) as Exclude<AssistantContent, string>));
    }
  }
  return out;
}

function toolResults(
  blocks: ReadonlyArray<ContentBlock>,
  toolNames: Map<string, string>,
  accepts: MediaSupport,
): ToolResultPart[] {
  // Images/documents beside a result (a screenshot, a restored attachment)
  // travel inside it, the way the tool returned them; ones the model cannot
  // read are named in its text instead.
  const beside = blocks.filter((b) => b.type === 'image' || b.type === 'document');
  const notes = beside.map((b) => leftOutNote(b, accepts)).filter((n): n is string => n !== undefined);
  const media = beside.filter((b) => leftOutNote(b, accepts) === undefined);
  const out: ToolResultPart[] = [];
  for (const block of blocks) {
    if (block.type !== 'tool_result') continue;
    const toolName = toolNames.get(block.toolUseId) ?? 'unknown_tool';
    const attached = media.splice(0);
    const said = notes.splice(0);
    const text = said.length > 0 ? [block.content, ...said].join('\n\n') : block.content;
    const output: ToolResultPart['output'] =
      attached.length > 0 && !block.isError
        ? {
            type: 'content',
            value: [
              { type: 'text', text },
              ...attached.map((m) => ({
                type: 'file' as const,
                data: { type: 'data' as const, data: (m as { data: string }).data },
                mediaType: (m as { mediaType: string }).mediaType,
              })),
            ],
          }
        : block.isError
          ? { type: 'error-text', value: block.content }
          : { type: 'text', value: text };
    out.push({ type: 'tool-result', toolCallId: block.toolUseId, toolName, output });
  }
  return out;
}

function hintedIndices(hints: ReadonlyArray<CacheHint>): Set<number> {
  const out = new Set<number>();
  for (const h of hints) if (typeof h.target === 'object') out.add(h.target.messageIndex);
  return out;
}

export function toGatewayPrompt(req: PromptRequest): GatewayPrompt {
  const accepts = req.accepts ?? ALL_MEDIA;
  const markers = wantsCacheMarkers(req.model);
  const hints = markers ? (req.cacheHints ?? []) : [];
  const cacheIndices = hintedIndices(hints);

  const systemTexts: string[] = [];
  const messages: ModelMessage[] = [];
  const toolNames = new Map<string, string>();

  req.messages.forEach((msg: ProviderMessage, index) => {
    const cache = cacheIndices.has(index) ? { providerOptions: ANTHROPIC_CACHE } : {};
    if (msg.role === 'system') {
      const text = textOf(msg.content);
      if (text) systemTexts.push(text);
      return;
    }
    if (msg.role === 'user') {
      const content = userContent(msg.content, accepts);
      if (content.length > 0) messages.push({ role: 'user', content, ...cache });
      return;
    }
    if (msg.role === 'assistant') {
      const content = assistantContent(msg.content, toolNames);
      if (content.length > 0) messages.push({ role: 'assistant', content, ...cache });
      return;
    }
    // tool_result: consecutive results join one tool message.
    const results = toolResults(msg.content, toolNames, accepts);
    if (results.length === 0) return;
    const last = messages.at(-1);
    if (last?.role === 'tool') {
      last.content.push(...results);
      if (cache.providerOptions) last.providerOptions = cache.providerOptions;
    } else {
      messages.push({ role: 'tool', content: results, ...cache });
    }
  });

  const systemFromMessages = systemTexts.join('\n\n');
  const instructions: SystemModelMessage[] = [systemFromMessages, req.system ?? '']
    .filter((text) => text.length > 0)
    .map((content) => ({ role: 'system', content }));
  const lastInstruction = instructions.at(-1);
  if (lastInstruction && hints.some((h) => h.target === 'system')) lastInstruction.providerOptions = ANTHROPIC_CACHE;

  return { instructions, messages, cacheTools: hints.some((h) => h.target === 'tools') };
}
