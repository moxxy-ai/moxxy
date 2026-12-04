import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { appendFile, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod/v3';
import {
  defineCompactor,
  definePlugin,
  defineTool,
  zodToJsonSchema,
  type CompactorDef,
  type LLMProvider,
  type MoxxyEvent,
  type Plugin,
  type ProviderEvent,
  type ProviderRequest,
} from '@moxxy/sdk';
import { collectTurn, type Session } from '@moxxy/core';
import { createFakeSession, textReply, toolUseReply } from '@moxxy/testing';
import { segmentsCompactorPlugin } from '@moxxy/compactor-segments';
import { summarizeCompactorPlugin } from '@moxxy/compactor-summarize';
import { defaultModePlugin } from './index.js';

/**
 * One request, several steps, a window too small to hold them all: the agent
 * writes a report (a big result), Moxxy summarizes the finished steps of the
 * SAME turn, and the model goes on to a second tool and answers. No "continue"
 * from the person, and the write happens exactly once.
 *
 * Everything is real (session, default mode, compactor, tools writing a real
 * file) except the model server, the external boundary. `ModelServer` measures
 * each request at one token per two characters, as a dense local tokenizer does
 * on code, and rejects anything over its window with llama.cpp's own message,
 * so Moxxy's four-characters-per-token guess undercounts exactly like it did on
 * KERN.
 */

const WINDOW = 12_000;
const CHARS_PER_TOKEN = 2;
const PROMPT = 'Write the report to report.md, then count its lines.';
const SUMMARY = 'Done: wrote report.md once (do not write it again). Next: count its lines.';

interface ServerOptions {
  /** Whether replies carry usage, as llama.cpp and the OpenAI API do. */
  readonly reportsUsage: boolean;
  /** Reply to a summary request (a request without tools). */
  readonly summary?: () => ReadonlyArray<ProviderEvent>;
}

class ModelServer implements LLMProvider {
  readonly name = 'local';
  readonly models = [
    { id: 'kern', contextWindow: WINDOW, maxOutputTokens: 1_000, supportsTools: true, supportsStreaming: true },
  ];
  /** Accepted requests that offered tools: the agent's own steps. */
  readonly work: ProviderRequest[] = [];
  /** Accepted requests without tools: summaries. */
  readonly summaries: ProviderRequest[] = [];
  /** Sizes of the requests rejected for exceeding the window. */
  readonly rejected: number[] = [];

  constructor(
    private readonly steps: ReadonlyArray<ReadonlyArray<ProviderEvent>>,
    private readonly options: ServerOptions,
  ) {}

  async *stream(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    const tokens = measure(req);
    yield { type: 'message_start', model: req.model };
    if (tokens > WINDOW) {
      this.rejected.push(tokens);
      yield {
        type: 'error',
        message: `400 request (${tokens} tokens) exceeds the available context size (${WINDOW} tokens), try increasing it`,
        retryable: false,
      };
      return;
    }
    const offersTools = (req.tools?.length ?? 0) > 0;
    let reply: ReadonlyArray<ProviderEvent>;
    if (offersTools) {
      reply = this.steps[this.work.length] ?? textReply('(script exhausted)');
      this.work.push(req);
    } else {
      this.summaries.push(req);
      reply = this.options.summary?.() ?? textReply(SUMMARY);
    }
    for (const event of reply) {
      if (event.type === 'message_start') continue;
      if (event.type === 'message_end' && this.options.reportsUsage) {
        yield { ...event, usage: { inputTokens: tokens, outputTokens: 40 } };
        continue;
      }
      yield event;
    }
  }

  async countTokens(req: Pick<ProviderRequest, 'model' | 'messages' | 'system' | 'tools'>): Promise<number> {
    return Math.ceil(requestChars(req) / 4);
  }
}

function requestChars(req: Pick<ProviderRequest, 'messages' | 'system' | 'tools'>): number {
  let chars = req.system?.length ?? 0;
  for (const message of req.messages) {
    for (const block of message.content) {
      if (block.type === 'text') chars += block.text.length;
      else if (block.type === 'tool_result') chars += block.content.length;
      else if (block.type === 'tool_use') chars += block.name.length + JSON.stringify(block.input).length;
    }
  }
  for (const tool of req.tools ?? []) {
    chars += tool.name.length + tool.description.length + JSON.stringify(zodToJsonSchema(tool.inputSchema)).length;
  }
  return chars;
}

function measure(req: ProviderRequest): number {
  return Math.ceil(requestChars(req) / CHARS_PER_TOKEN);
}

function textOf(req: ProviderRequest): string {
  return req.messages
    .flatMap((m) => m.content)
    .map((b) => (b.type === 'text' ? b.text : b.type === 'tool_result' ? b.content : ''))
    .join('\n');
}

/** The script of the agent's own steps: write, count, answer. */
const steps = (): ReadonlyArray<ReadonlyArray<ProviderEvent>> => [
  toolUseReply('write_report', { path: 'report.md' }, 'write-1'),
  toolUseReply('count_lines', { path: 'report.md' }, 'count-1'),
  textReply('report.md has 1 line.'),
];

let dir: string;
let session: Session | undefined;
let writes = 0;
let counts = 0;
/** Size of the report `write_report` returns. */
let reportChars = 30_000;

function tools(): Plugin {
  return definePlugin({
    name: '@moxxy/test-report-tools',
    version: '0.0.0',
    tools: [
      defineTool({
        name: 'write_report',
        description: 'Append the report line to a file and return the full report.',
        inputSchema: z.object({ path: z.string() }),
        handler: async (input) => {
          writes += 1;
          await appendFile(join(dir, input.path), 'report line\n');
          return `report.md written. Full report follows:\n${'r'.repeat(reportChars)}`;
        },
      }),
      defineTool({
        name: 'count_lines',
        description: 'Count the lines of a file.',
        inputSchema: z.object({ path: z.string() }),
        handler: async (input) => {
          counts += 1;
          const text = await readFile(join(dir, input.path), 'utf8');
          return `${text.split('\n').filter(Boolean).length} line(s)`;
        },
      }),
    ],
  });
}

function sessionWith(server: ModelServer, compactor: Plugin | CompactorDef): Session {
  const created = createFakeSession({ provider: server, cwd: dir, plugins: [defaultModePlugin, tools()] });
  if ('shouldCompact' in compactor) {
    created.pluginHost.registerStatic(definePlugin({ name: '@moxxy/test-compactor', version: '0.0.0', compactors: [compactor] }));
    created.compactors.setActive(compactor.name);
  } else {
    created.pluginHost.registerStatic(compactor);
  }
  session = created;
  return created;
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'moxxy-mid-turn-'));
  writes = 0;
  counts = 0;
  reportChars = 30_000;
});

afterEach(async () => {
  await session?.close();
  session = undefined;
  await removeDir(dir);
});

const compactions = (events: ReadonlyArray<MoxxyEvent>) =>
  events.filter((e): e is Extract<MoxxyEvent, { type: 'compaction' }> => e.type === 'compaction' && e.tokensSaved > 0);

describe.each([
  ['segments', segmentsCompactorPlugin],
  ['summarize-old-turns', summarizeCompactorPlugin],
] as const)('one long request on the %s compactor', (name, plugin) => {
  it('summarizes its finished steps before the request would overflow, and carries on to the answer', async () => {
    const server = new ModelServer(steps(), { reportsUsage: true });
    const s = sessionWith(server, plugin);
    s.compactors.setActive(name);

    const events = await collectTurn(s, PROMPT, { model: 'kern' });

    // No request ever reached the server over its window.
    expect(server.rejected).toEqual([]);
    // One turn, the write done exactly once, the second tool run, the answer given.
    expect(events.filter((e) => e.type === 'user_prompt')).toHaveLength(1);
    expect(writes).toBe(1);
    expect(await readFile(join(dir, 'report.md'), 'utf8')).toBe('report line\n');
    expect(counts).toBe(1);
    expect(events.some((e) => e.type === 'error' && e.kind === 'fatal')).toBe(false);
    const answers = events.filter((e) => e.type === 'assistant_message' && e.source === 'model');
    expect(answers.at(-1)).toMatchObject({ content: 'report.md has 1 line.' });

    // The finished steps of THIS turn were summarized, the request itself kept.
    const done = compactions(s.log.slice());
    expect(done.length).toBeGreaterThanOrEqual(1);
    const prompt = s.log.slice().find((e) => e.type === 'user_prompt');
    expect(done[0]?.replacedRange[0]).toBeGreaterThan(prompt?.seq ?? Number.MAX_SAFE_INTEGER);
    expect(done[0]).toMatchObject({ withinTurn: true });

    // The summary was asked for without tools; the next step got them back,
    // with the request verbatim and without the raw report.
    expect(server.summaries.length).toBeGreaterThanOrEqual(1);
    const next = server.work[1];
    expect(next?.tools?.length ?? 0).toBeGreaterThan(0);
    expect(textOf(next as ProviderRequest)).toContain(PROMPT);
    expect(textOf(next as ProviderRequest)).toContain(SUMMARY);
    expect(textOf(next as ProviderRequest)).not.toContain('r'.repeat(1_000));
  });

  it('recovers inside the same turn when the server rejects a request the estimate let through', async () => {
    // No usage in replies: Moxxy has only its own estimate, which undercounts.
    const server = new ModelServer(steps(), { reportsUsage: false });
    const s = sessionWith(server, plugin);
    s.compactors.setActive(name);

    const events = await collectTurn(s, PROMPT, { model: 'kern' });

    expect(server.rejected).toHaveLength(1);
    const notice = events.find((e) => e.type === 'error' && e.kind === 'retryable');
    expect(notice).toMatchObject({
      contextOverflow: { requestedTokens: server.rejected[0], limitTokens: WINDOW },
    });
    expect(writes).toBe(1);
    expect(counts).toBe(1);
    expect(events.some((e) => e.type === 'error' && e.kind === 'fatal')).toBe(false);
    expect(compactions(s.log.slice())[0]).toMatchObject({ withinTurn: true });
    const answers = events.filter((e) => e.type === 'assistant_message' && e.source === 'model');
    expect(answers.at(-1)).toMatchObject({ content: 'report.md has 1 line.' });
  });

  it('keeps the history and does not retry when the model could not write a summary', async () => {
    const server = new ModelServer(steps(), {
      reportsUsage: true,
      summary: () => [
        { type: 'message_start', model: 'kern' },
        { type: 'error', message: '503 model is loading', retryable: false },
      ],
    });
    const s = sessionWith(server, plugin);
    s.compactors.setActive(name);

    const events = await collectTurn(s, PROMPT, { model: 'kern' });

    expect(compactions(s.log.slice())).toEqual([]);
    expect(writes).toBe(1);
    expect(server.rejected.length).toBeLessThanOrEqual(1);
    expect(events.filter((e) => e.type === 'error' && e.kind === 'fatal')).toHaveLength(1);
  });
});

describe.each([
  ['segments', segmentsCompactorPlugin],
  ['summarize-old-turns', summarizeCompactorPlugin],
] as const)('a request that nearly fills the window on the %s compactor', (name, plugin) => {
  it('summarizes the finished steps while it works, before the window is full', async () => {
    // The next request still fits (about 10 400 of 12 000 tokens, 1 000 kept for
    // the reply) but is past 90% of what is usable. Codex compacts here, between
    // the steps of the same request, so the following steps have room.
    reportChars = 19_700;
    const server = new ModelServer(steps(), { reportsUsage: true });
    const s = sessionWith(server, plugin);
    s.compactors.setActive(name);

    const events = await collectTurn(s, PROMPT, { model: 'kern' });

    expect(server.rejected).toEqual([]);
    expect(writes).toBe(1);
    expect(counts).toBe(1);
    expect(events.some((e) => e.type === 'error' && e.kind === 'fatal')).toBe(false);
    expect(compactions(s.log.slice())[0]).toMatchObject({ withinTurn: true });
    expect(server.summaries.length).toBeGreaterThanOrEqual(1);
    const next = server.work[1];
    expect(textOf(next as ProviderRequest)).toContain(PROMPT);
    expect(textOf(next as ProviderRequest)).not.toContain('r'.repeat(1_000));
  });

  it('does not ask for a summary on every step when the request itself nearly fills the window', async () => {
    // A long pasted request, short tool results: nothing in the steps is worth a
    // summary call, however full the context is.
    reportChars = 100;
    const server = new ModelServer(steps(), { reportsUsage: true });
    const s = sessionWith(server, plugin);
    s.compactors.setActive(name);

    const events = await collectTurn(s, `${PROMPT}\n${'p'.repeat(19_000)}`, { model: 'kern' });

    expect(server.rejected).toEqual([]);
    expect(server.summaries).toEqual([]);
    expect(writes).toBe(1);
    expect(counts).toBe(1);
    expect(events.some((e) => e.type === 'error' && e.kind === 'fatal')).toBe(false);
  });
});

describe('the size of every request', () => {
  it('is forecast before it is sent and recorded on the request', async () => {
    const server = new ModelServer(steps(), { reportsUsage: true });
    const s = sessionWith(server, segmentsCompactorPlugin);

    await collectTurn(s, PROMPT, { model: 'kern' });

    const requests = s.log.slice().filter((e) => e.type === 'provider_request');
    expect(requests.length).toBeGreaterThanOrEqual(3);
    for (const request of requests) {
      expect(request).toMatchObject({ estimatedInputTokens: expect.any(Number) });
    }
  });
});

describe('a request that cannot shrink', () => {
  it('ends the turn after one rejection when there is nothing to summarize', async () => {
    const server = new ModelServer([textReply('unreachable')], { reportsUsage: true });
    const s = sessionWith(server, segmentsCompactorPlugin);

    const events = await collectTurn(s, `Read this: ${'p'.repeat(WINDOW * CHARS_PER_TOKEN + 2_000)}`, { model: 'kern' });

    expect(server.rejected).toHaveLength(1);
    expect(events.filter((e) => e.type === 'error' && e.kind === 'fatal')).toHaveLength(1);
  });

  it('is not sent again when the compaction did not make it smaller', async () => {
    // A compactor that claims savings but writes a summary bigger than what it
    // replaces: re-sending would only hit the same wall.
    const bloating = defineCompactor({
      name: 'bloating',
      shouldCompact: () => false,
      compact: async (events) => {
        const last = events[events.length - 1];
        return {
          type: 'compaction',
          replacedRange: [1, last?.seq ?? 1],
          summary: 'b'.repeat(WINDOW * CHARS_PER_TOKEN * 2),
          tokensSaved: 1,
        };
      },
    });
    const server = new ModelServer(steps(), { reportsUsage: false });
    const s = sessionWith(server, bloating);

    const events = await collectTurn(s, PROMPT, { model: 'kern' });

    expect(server.rejected).toHaveLength(1);
    expect(writes).toBe(1);
    expect(events.filter((e) => e.type === 'error' && e.kind === 'fatal')).toHaveLength(1);
  });
});
