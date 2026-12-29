/**
 * What a chat's media library holds, folded event by event from its log: the
 * photos and files the person attached, the images tools showed the agent, and
 * every link a message made clickable. Only the log's own words decide: a page
 * the agent opened without writing its address into the chat is not a link.
 *
 * A link is read with the parser the conversation draws with (GFM, as
 * react-markdown + remark-gfm), so the library holds exactly the links that are
 * clickable in the chat, and none from inside code.
 *
 * Bytes never enter the fold. An entry keeps where its event sits in the log
 * file (`at`) and which of its images it is (`index`), so the bytes are read
 * back only when the window draws the image. An image kept in a file of its
 * own beside the log is known by that file's name (`stored`) and never opened.
 *
 * Repeats show once, at their newest: the same bytes are one item whoever sent
 * them. (The store goes further for the agent's screenshots of one screen.)
 */

import { createHash } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod/v3';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import { attachmentBytes, isTurnSettled, isWorkingScreenshot, type MoxxyEvent, type UserPromptAttachment } from '@moxxy/sdk';
import { storedPictureFile } from '@moxxy/core';
import type { ChatMediaFile, ChatMediaImage, ChatMediaLink, ChatMediaOwner } from '@moxxy/desktop-ipc-contract';
import { digestKey, imageKey } from './image-key';
import { localMediaFilePath, pictureId, pictureType } from './local-file';
import { listedToolPictures } from './tool-pictures';

/** Where an event's line sits in the log file, in bytes. */
export interface LineAt {
  readonly offset: number;
  readonly length: number;
}

/** A library item as the log alone gives it, before the disk adds where its image is drawn from. */
export type CollectedItem = ChatMediaFile | ChatMediaLink | Omit<ChatMediaImage, 'version' | 'src' | 'thumbnail'>;

export interface ChatMediaEntry {
  readonly item: CollectedItem;
  readonly at: LineAt;
  /** The attachment's or the tool image's position inside its event. */
  readonly index: number;
  /** Where a picture a message showed from a file is; its bytes are read from there. */
  readonly file?: string;
  /** The file beside the log a picture of this chat is kept in, by name; absent for one inside the log. */
  readonly stored?: string;
}

export interface ChatMediaCollectorOptions {
  /** How many bytes a file beside the log holds, by its name; null once it is gone. */
  readonly storedBytes?: (file: string) => number | null;
}

export interface ChatMediaState {
  readonly version: typeof STATE_VERSION;
  /** Insertion order is age: a repeat moves its entry to the end. */
  readonly entries: ReadonlyArray<readonly [string, ChatMediaEntry]>;
  /** Calls still waiting on their result, by call id: the words for its images. */
  readonly calls: ReadonlyArray<readonly [string, string]>;
  /** Working screenshots not settled yet, by seq. */
  readonly working?: ReadonlyArray<number>;
}

const STATE_VERSION = 5;
const itemBase = {
  id: z.string(),
  owner: z.enum(['me', 'agent']),
  seq: z.number().int().nonnegative(),
  ts: z.number().finite(),
  caption: z.string(),
};
const cachedEntry = z.object({
  at: z.object({ offset: z.number().int().nonnegative(), length: z.number().int().nonnegative() }),
  index: z.number().int().nonnegative(),
  file: z.string().optional(),
  stored: z.string().regex(/^[0-9a-f]{64}\.[a-z0-9]{1,8}$/).optional(),
  item: z.discriminatedUnion('kind', [
    z.object({
      ...itemBase,
      kind: z.literal('image'),
      mediaType: z.string(),
      name: z.string().nullable(),
      bytes: z.number().nonnegative(),
    }),
    z.object({
      ...itemBase,
      kind: z.literal('file'),
      name: z.string(),
      mediaType: z.string().nullable(),
      bytes: z.number().nonnegative().nullable(),
      path: z.string().nullable(),
    }),
    z.object({
      ...itemBase,
      kind: z.literal('link'),
      url: z
        .string()
        .url()
        .refine((url) => /^https?:/.test(url)),
      label: z.string().nullable(),
    }),
  ]),
});
const cachedState = z.object({
  version: z.literal(STATE_VERSION),
  entries: z.array(z.tuple([z.string(), cachedEntry])),
  calls: z.array(z.tuple([z.string(), z.string()])),
  /** Seqs of working screenshots not settled yet; absent in a state saved before them. */
  working: z.array(z.number()).optional(),
});
const CAPTION_CHARS = 300;
/** Calls whose result never came (an aborted turn) must not pile up forever. */
const MAX_PENDING_CALLS = 500;

export class ChatMediaCollector {
  private readonly byKey: Map<string, ChatMediaEntry>;
  private readonly calls: Map<string, string>;
  private readonly storedBytes: (file: string) => number | null;
  /** Working screenshots not settled yet, oldest first (see the SDK's `working-screenshots.ts`). */
  private working: number[];

  constructor(state?: ChatMediaState, options: ChatMediaCollectorOptions = {}) {
    this.byKey = new Map(state?.entries ?? []);
    this.calls = new Map(state?.calls ?? []);
    this.working = [...(state?.working ?? [])];
    this.storedBytes = options.storedBytes ?? (() => null);
  }

  static fromJSON(raw: unknown, options: ChatMediaCollectorOptions = {}): ChatMediaCollector {
    return new ChatMediaCollector(cachedState.parse(raw), options);
  }

  toJSON(): ChatMediaState {
    return { version: STATE_VERSION, entries: [...this.byKey], calls: [...this.calls], working: [...this.working] };
  }

  /** Newest first. */
  entries(): ChatMediaEntry[] {
    return [...this.byKey.values()].reverse();
  }

  /** Every entry with the key it is kept under, oldest first. */
  keyed(): Array<[string, ChatMediaEntry]> {
    return [...this.byKey];
  }

  /** Seqs of the working screenshots a running turn may still leave behind. */
  openWorking(): ReadonlySet<number> {
    return new Set(this.working);
  }

  /** The entry with this id and the key it is kept under: an image's key names its bytes ({@link imageKey}). */
  find(id: string): { readonly key: string; readonly entry: ChatMediaEntry } | null {
    for (const [key, entry] of this.byKey) if (entry.item.id === id) return { key, entry };
    return null;
  }

  add(event: MoxxyEvent, at: LineAt): void {
    switch (event.type) {
      case 'user_prompt':
        // A prompt a trigger wrote (a webhook body, a schedule, a voice
        // transcript) is not something the person put into the chat.
        if (event.origin) return;
        this.addAttachments(event, at);
        this.addMarkdown(event.text, 'me', event, at);
        return;
      case 'assistant_message':
        this.addMarkdown(event.content, 'agent', event, at);
        return;
      case 'tool_call_requested':
        this.calls.set(event.callId, captionOf([event.name, ...inputWords(event.input)].join(' ')));
        while (this.calls.size > MAX_PENDING_CALLS) {
          const oldest = this.calls.keys().next().value;
          if (oldest === undefined) break;
          this.calls.delete(oldest);
        }
        return;
      case 'tool_result': {
        const call = this.calls.get(event.callId) ?? '';
        this.calls.delete(event.callId);
        if (!event.ok) return;
        if (isWorkingScreenshot(event.output)) this.working.push(event.seq);
        const shown = listedToolPictures(event.output, this.storedBytes);
        if (!shown) return;
        const caption = captionOf(`${call} ${shown.text}`);
        shown.pictures.forEach((picture, index) => {
          this.put(picture.key, {
            item: {
              kind: 'image',
              id: `t:${event.seq}:${index}`,
              owner: 'agent',
              seq: event.seq,
              ts: event.ts,
              caption,
              mediaType: picture.mediaType,
              name: null,
              bytes: picture.bytes,
            },
            at,
            index,
            stored: picture.stored,
          });
        });
        return;
      }
      case 'plugin_event':
        if (isTurnSettled(event)) this.settleWorking();
        return;
      default:
        return;
    }
  }

  /** A turn finished: the newest working screenshot stays, the others leave the library. */
  private settleWorking(): void {
    this.working.pop();
    const closed = new Set(this.working);
    this.working = [];
    if (closed.size === 0) return;
    for (const [key, entry] of this.byKey) {
      if (entry.item.owner === 'agent' && entry.item.kind === 'image' && closed.has(entry.item.seq)) this.byKey.delete(key);
    }
  }

  private addAttachments(event: Extract<MoxxyEvent, { type: 'user_prompt' }>, at: LineAt): void {
    const caption = captionOf(event.text);
    (event.attachments ?? []).forEach((att, index) => {
      const base = {
        owner: 'me' as const,
        seq: event.seq,
        ts: event.ts,
        caption,
        id: `a:${event.seq}:${index}`,
      };
      if (att.kind === 'image' && att.mediaType) {
        const stored = storedPictureFile(att);
        this.put(stored ? digestKey(stored.slice(0, 64)) : imageKey(att.content), {
          item: {
            ...base,
            kind: 'image',
            mediaType: att.mediaType,
            name: att.name ?? null,
            bytes: attachmentBytes(att),
          },
          at,
          index,
          stored,
        });
      } else if (att.kind === 'document' || att.kind === 'file') {
        const name = attachmentName(att);
        this.put(`att:${name}:${digest(att.content)}`, {
          item: {
            ...base,
            kind: 'file',
            name,
            mediaType: att.mediaType ?? null,
            bytes: attachmentBytes(att),
            path: null,
          },
          at,
          index,
        });
      }
    });
  }

  private addMarkdown(text: string, owner: ChatMediaOwner, event: MoxxyEvent, at: LineAt): void {
    if (!text) return;
    for (const link of linksIn(text)) {
      const base = { owner, seq: event.seq, ts: event.ts, caption: captionOf(link.context) };
      if (link.picture) {
        this.addPicture(link.url, base, at);
        continue;
      }
      const file = localMediaFilePath(link.url);
      if (file) {
        this.put(`path:${file}`, {
          item: {
            ...base,
            kind: 'file',
            id: `f:${file}`,
            name: path.basename(file),
            mediaType: null,
            bytes: null,
            path: file,
          },
          at,
          index: 0,
        });
        continue;
      }
      // GFM turns the prose word 'www.' into an autolink.
      if (link.label === 'www' && link.url === 'http://www') continue;
      const url = webUrl(link.url);
      if (!url) continue;
      this.put(`url:${url}`, {
        item: { ...base, kind: 'link', id: `l:${url}`, url, label: labelOf(link.label, link.url, url) },
        at,
        index: 0,
      });
    }
  }

  /** A picture a message shows from a file on this computer; any other picture address is left out. */
  private addPicture(
    url: string,
    base: { readonly owner: ChatMediaOwner; readonly seq: number; readonly ts: number; readonly caption: string },
    at: LineAt,
  ): void {
    const id = pictureId(url);
    const mediaType = id && pictureType(id);
    if (!id || !mediaType) return;
    const file = id.slice('p:'.length);
    this.put(`pic:${file}`, {
      item: { ...base, kind: 'image', id, mediaType, name: path.basename(file), bytes: 0 },
      at,
      index: 0,
      file,
    });
  }

  /** A repeat moves to the newest place; something the person sent stays theirs. */
  private put(key: string, entry: ChatMediaEntry): void {
    const earlier = this.byKey.get(key);
    this.byKey.delete(key);
    if (!earlier) {
      this.byKey.set(key, entry);
      return;
    }
    const owner: ChatMediaOwner = earlier.item.owner === 'me' ? 'me' : entry.item.owner;
    const item: CollectedItem = { ...entry.item, owner };
    if (item.kind === 'image' && earlier.item.kind === 'image' && item.name === null) {
      this.byKey.set(key, { ...entry, item: { ...item, name: earlier.item.name } });
      return;
    }
    this.byKey.set(key, { ...entry, item });
  }
}

// ---------- links -------------------------------------------------------------

interface MdNode {
  readonly type: string;
  readonly value?: string;
  readonly url?: string;
  readonly identifier?: string;
  readonly alt?: string | null;
  readonly children?: ReadonlyArray<MdNode>;
}

interface FoundLink {
  readonly url: string;
  readonly label: string;
  /** The text of the block the link sits in. */
  readonly context: string;
  /** Drawn in place (`![alt](url)`), not a link to click. */
  readonly picture?: true;
}

/** Blocks whose text is a link's context. */
const CONTEXT_BLOCKS = new Set(['paragraph', 'heading', 'tableCell']);

function linksIn(markdown: string): FoundLink[] {
  const root: MdNode = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  const found: FoundLink[] = [];
  const definitions = new Map<string, string>();
  const define = (node: MdNode): void => {
    if (node.type === 'definition' && node.identifier && node.url && !definitions.has(node.identifier))
      definitions.set(node.identifier, node.url);
    for (const child of node.children ?? []) define(child);
  };
  define(root);
  const walk = (node: MdNode, block: MdNode | null): void => {
    const context = CONTEXT_BLOCKS.has(node.type) ? node : block;
    const url =
      node.type === 'link'
        ? node.url
        : node.type === 'linkReference' && node.identifier
          ? definitions.get(node.identifier)
          : undefined;
    if (url) {
      found.push({ url, label: textOf(node), context: context ? textOf(context) : textOf(node) });
      return;
    }
    if (node.type === 'image' && node.url) {
      found.push({ url: node.url, label: node.alt ?? '', context: context ? textOf(context) : (node.alt ?? ''), picture: true });
      return;
    }
    for (const child of node.children ?? []) walk(child, context);
  };
  walk(root, null);
  return found;
}

function textOf(node: MdNode): string {
  if (node.value !== undefined) return node.value;
  return (node.children ?? []).map(textOf).join('');
}

/** A clickable http(s) address, normalised for deduplication. */
function webUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/** The link's own words, or null when it shows just its address. */
function labelOf(label: string, raw: string, url: string): string | null {
  const text = label.trim();
  if (!text || text === raw || text === url || `http://${text}` === raw || `${text}/` === url) return null;
  return text;
}

// ---------- small helpers -----------------------------------------------------

function captionOf(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, CAPTION_CHARS);
}

/** The words of a call's input worth searching by: its short top-level strings. */
function inputWords(input: unknown): string[] {
  if (typeof input !== 'object' || input === null) return [];
  return Object.values(input).filter(
    (value): value is string => typeof value === 'string' && value.length <= 300,
  );
}

function attachmentName(att: UserPromptAttachment): string {
  if (att.name) return path.basename(att.name);
  return att.kind === 'document' ? 'document' : 'file';
}

function digest(content: string): string {
  return createHash('sha1').update(content).digest('hex').slice(0, 20);
}
