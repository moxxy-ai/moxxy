import {
  MoxxyError,
  attachmentKey,
  asTurnId,
  conversationTurns,
  defineTool,
  findAttachment,
  listAttachments,
  searchConversation,
  z,
  type MoxxyEvent,
  type RestoredAttachmentOutput,
} from '@moxxy/sdk';
import { dropDanglingSurrogate } from './util.js';

const MAX_FULL_CHARS = 200_000;
const SUMMARY_CHARS = 1_500;
const SEARCH_LIMIT = 5;

/**
 * Retrieve content that turn-boundary elision replaced with a stub. The model
 * sees stubs like `[output elided — 4.2 KB · recall("call_123") to view]`; it
 * calls this tool with that callId (or a seq / turnId) to pull the full text
 * back in. It also searches the whole conversation (`query`) and reads a turn
 * by its number (`turn`): an agent connection whose own session is gone works
 * from Moxxy's record that way. Read-only over the event log — must run
 * in-process (it reads `ctx.log`, which an out-of-process isolator wouldn't carry).
 */
export const recallTool = defineTool({
  name: 'recall',
  icon: 'search',
  description:
    'Search this whole conversation or read back earlier content. `query` finds the ' +
    'earlier turns that mention its words (with their turn numbers); `turn` reads one ' +
    'turn in full, by its number. Pass the `callId` shown in an "[output elided — recall(...)]" stub to get a ' +
    'tool result back, or a `seq` / `turnId` to recall an earlier message or whole ' +
    'turn. Pass `attachment` (a file name, or the key a "recall({ attachment })" note gives) ' +
    'to see a file attached earlier again, even one from a summarized turn. ' +
    'Set `summarize: true` for a truncated preview instead of the full text. ' +
    'Only call this when you actually need the detail — the recent context is always ' +
    'present verbatim.',
  inputSchema: z.object({
    query: z.string().optional().describe('Words to search the whole conversation for, e.g. "database port".'),
    turn: z.number().int().positive().optional().describe('Read this turn of the conversation in full, by its number.'),
    callId: z.string().optional().describe('The callId from an elided tool-result stub.'),
    seq: z.number().int().nonnegative().optional().describe('Event sequence number to recall.'),
    turnId: z.string().optional().describe('Recall every message from this turn.'),
    attachment: z
      .string()
      .optional()
      .describe('A file attached earlier: its name (e.g. "umowa.pdf") or its key (e.g. "12:0").'),
    summarize: z
      .boolean()
      .optional()
      .describe('Return a truncated preview instead of the full content.'),
  }),
  permission: { action: 'allow' },
  isolation: {
    required: 'inproc',
    capabilities: { net: { mode: 'none' }, timeMs: 5_000 },
  },
  handler: ({ query, turn, callId, seq, turnId, attachment, summarize }, ctx) => {
    // An attachment is checked before the anti-thrash belt: restoring one again
    // is how the model gets it back once newer files pushed it out.
    if (attachment !== undefined) return recallAttachment(ctx.log.slice(), attachment, summarize);

    // Idempotency belt (anti-thrash): if this exact target was recalled in the
    // recent window, its result is already in context — return a pointer rather
    // than re-injecting the bytes and risking a recall loop. Window by position
    // (the last RECENT events) rather than `seq >= length - RECENT`, which
    // conflates a count with a seq and skews once seq ≠ arrayIndex. Scan only
    // the recent slice rather than copying the whole log per call.
    const RECENT = 40;
    const prior = ctx.log
      .slice(-RECENT)
      .find(
        (e) =>
          e.type === 'tool_call_requested' &&
          e.name === 'recall' &&
          e.callId !== ctx.callId &&
          recallTargetMatches(e.input, { query, turn, callId, seq, turnId }),
      );
    if (prior) {
      return `[already recalled just above — not re-injecting to save context; scroll up for the full content]`;
    }

    if (query !== undefined) {
      const matches = searchConversation(ctx.log, query, { limit: SEARCH_LIMIT, exceptTurnId: ctx.turnId });
      if (matches.length === 0) return `No earlier turn mentions "${query}". Try other words, or fewer.`;
      const found = matches.map(({ turn: t, snippets }) => {
        const said = t.said.join(' ').replace(/\s+/g, ' ').trim();
        return [`Turn ${t.number}: ${said.length > 300 ? `${said.slice(0, 299)}…` : said}`, ...snippets.map((s) => `  ${s}`)].join('\n');
      });
      return `${found.join('\n\n')}\n\nRead a turn in full with recall({ turn: <number> }).`;
    }

    if (turn !== undefined) {
      const found = conversationTurns(ctx.log).find((t) => t.number === turn);
      if (!found) throw new MoxxyError({ code: 'TOOL_ERROR', message: `recall: this conversation has no turn ${turn}.` });
      const body = ctx.log.byTurn(found.turnId).map(renderEvent).filter(Boolean).join('\n\n');
      return present(`[turn ${turn}]\n\n${body}`, summarize);
    }

    if (callId) {
      // Scan only the relevant event subsets via the reader's typed accessors
      // rather than copying and linearly scanning the entire log.
      const result = ctx.log.ofType('tool_result').find((e) => e.callId === callId);
      if (result) return present(renderToolResult(result), summarize);
      const req = ctx.log.ofType('tool_call_requested').find((e) => e.callId === callId);
      if (req) return present(`${req.name}(${safeJson(req.input)})`, summarize);
      throw new MoxxyError({ code: 'TOOL_ERROR', message: `recall: no event found for callId "${callId}".` });
    }

    if (seq != null) {
      const e = ctx.log.at(seq);
      if (!e) throw new MoxxyError({ code: 'TOOL_ERROR', message: `recall: no event at seq ${seq}.` });
      const text = renderEvent(e);
      if (!text)
        throw new MoxxyError({
          code: 'TOOL_ERROR',
          message: `recall: event at seq ${seq} has no recallable content.`,
        });
      return present(text, summarize);
    }

    if (turnId) {
      const turnEvents = ctx.log.byTurn(asTurnId(turnId));
      const body = turnEvents.map(renderEvent).filter(Boolean).join('\n\n');
      if (!body)
        throw new MoxxyError({
          code: 'TOOL_ERROR',
          message: `recall: no recallable content for turn "${turnId}".`,
        });
      return present(body, summarize);
    }

    throw new MoxxyError({
      code: 'TOOL_ERROR',
      message: 'recall: provide one of `query`, `turn`, `callId`, `seq`, `turnId`, or `attachment`.',
    });
  },
});

/**
 * An image or document comes back as a pointer: the bytes stay once in the
 * log, and the projection shows the original beside this result. A text
 * attachment is simply its text.
 */
function recallAttachment(
  events: ReadonlyArray<MoxxyEvent>,
  query: string,
  summarize?: boolean,
): string | RestoredAttachmentOutput {
  const found = findAttachment(events, query);
  if (!found) {
    const known = listAttachments(events);
    throw new MoxxyError({
      code: 'TOOL_ERROR',
      message:
        `recall: no attachment "${query}" in this conversation. ` +
        (known.length > 0 ? `Attached so far: ${known.join(', ')}.` : 'Nothing has been attached yet.'),
    });
  }
  const { seq, index, attachment: att } = found;
  const name = att.name ?? att.kind;
  if (att.kind === 'image' && (att.omittedBytes !== undefined || !att.content)) {
    throw new MoxxyError({ code: 'TOOL_ERROR', message: `recall: the attached image "${name}" is unavailable.` });
  }
  if (att.kind !== 'image' && att.kind !== 'document') {
    return present(`[${att.kind} ${name}]\n${att.content}`, summarize);
  }
  return {
    forModel: `[${att.kind} "${name}" restored — it is attached to this result.]`,
    restoredAttachment: { seq, index },
  };
}

function recallTargetMatches(
  input: unknown,
  target: { query?: string; turn?: number; callId?: string; seq?: number; turnId?: string },
): boolean {
  if (!input || typeof input !== 'object') return false;
  const i = input as { query?: unknown; turn?: unknown; callId?: unknown; seq?: unknown; turnId?: unknown };
  if (target.query !== undefined) return i.query === target.query;
  if (target.turn !== undefined) return i.turn === target.turn;
  if (target.callId !== undefined) return i.callId === target.callId;
  if (target.seq !== undefined) return i.seq === target.seq;
  if (target.turnId !== undefined) return i.turnId === target.turnId;
  return false;
}

function renderToolResult(e: Extract<MoxxyEvent, { type: 'tool_result' }>): string {
  if (e.error) return `[error:${e.error.kind}] ${e.error.message}`;
  return typeof e.output === 'string' ? e.output : safeJson(e.output, 2);
}

function renderEvent(e: MoxxyEvent): string {
  switch (e.type) {
    case 'user_prompt': {
      const images = (e.attachments ?? []).flatMap((att, index) => att.kind === 'image'
        ? [`Attached: ${att.name ?? 'image'} — recall({ attachment: "${attachmentKey(e.seq, index)}" })`]
        : []);
      return [`[user] ${e.text}`, ...images].join('\n');
    }
    case 'assistant_message':
      return `[assistant] ${e.content}`;
    case 'tool_call_requested':
      return `[tool_use ${e.name}] ${safeJson(e.input)}`;
    case 'tool_result':
      return `[tool_result ${e.ok ? 'ok' : 'err'}] ${renderToolResult(e)}`;
    default:
      return '';
  }
}

function present(text: string, summarize?: boolean): string {
  if (summarize && text.length > SUMMARY_CHARS) {
    return `${dropDanglingSurrogate(text.slice(0, SUMMARY_CHARS))}\n… (${text.length - SUMMARY_CHARS} more chars — call recall again without summarize for the full text)`;
  }
  return text.length > MAX_FULL_CHARS
    ? `${dropDanglingSurrogate(text.slice(0, MAX_FULL_CHARS))}\n… (truncated)`
    : text;
}

function safeJson(v: unknown, indent?: number): string {
  try {
    return JSON.stringify(v ?? '', null, indent);
  } catch {
    return String(v);
  }
}
