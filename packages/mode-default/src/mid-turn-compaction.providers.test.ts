import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { appendFile, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { z } from 'zod/v3';
import { definePlugin, defineTool, type LLMProvider, type MoxxyEvent, type Plugin } from '@moxxy/sdk';
import { collectTurn, type Session } from '@moxxy/core';
import { createFakeSession } from '@moxxy/testing';
import { segmentsCompactorPlugin } from '@moxxy/compactor-segments';
import { localProviderDef } from '@moxxy/plugin-provider-local';
import { openaiProviderDef } from '@moxxy/plugin-provider-openai';
import { defaultModePlugin } from './index.js';

/**
 * The same one-request, several-steps run as `mid-turn-compaction.test.ts`, but
 * through the real provider code and a real HTTP exchange:
 *
 *  - `local`: the Local provider against a llama.cpp-like server (KERN behind its
 *    bridge): LM Studio-style model discovery reporting the loaded context,
 *    no Responses route, Chat Completions with usage, and llama.cpp's HTTP 400
 *    `exceed_context_size_error` when a request is too big.
 *  - `api`: the OpenAI provider against a Responses-API server answering
 *    `context_length_exceeded` (which carries no sizes).
 *
 * The HTTP server is the only stand-in: it counts a request's size from its raw
 * JSON body at two characters per token and enforces `limit`.
 */

const WINDOW = 12_000;
const CHARS_PER_TOKEN = 2;
const PROMPT = 'Write the report to report.md, then count its lines.';

type Wire = 'local' | 'api';

interface ServerScript {
  readonly wire: Wire;
  /** What the server really accepts. */
  readonly limit: number;
  /** The window its catalog advertises (or the API model is configured with); defaults to `WINDOW`. */
  readonly advertised?: number;
}

interface Exchange {
  readonly url: string;
  readonly tokens: number;
  readonly tools: boolean;
  readonly rejected: boolean;
  readonly messages: readonly unknown[];
}

let server: Server | undefined;
let dir: string;
let session: Session | undefined;
let writes = 0;
let counts = 0;
let reportChars = 30_000;

/** The agent's steps, by how many tool-offering requests were accepted so far. */
const STEPS = ['write_report', 'count_lines', 'answer'] as const;

async function startServer(script: ServerScript): Promise<{ baseURL: string; exchanges: Exchange[] }> {
  const exchanges: Exchange[] = [];
  let accepted = 0;
  server = createServer(async (req, res) => {
    if (req.method === 'GET') return discovery(req, res, script.advertised ?? WINDOW);
    let raw = '';
    for await (const chunk of req) raw += chunk;
    if (script.wire === 'local' && req.url === '/v1/responses') {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('404 page not found');
      return;
    }
    const body = JSON.parse(raw) as { tools?: unknown[]; messages?: unknown[]; input?: unknown[] };
    const tokens = Math.ceil(raw.length / CHARS_PER_TOKEN);
    const tools = (body.tools?.length ?? 0) > 0;
    const rejected = tokens > script.limit;
    exchanges.push({ url: req.url ?? '', tokens, tools, rejected, messages: body.messages ?? body.input ?? [] });
    if (rejected) return overflow(res, script, tokens);
    if (!tools) return reply(res, script.wire, { text: 'Done: wrote report.md once (do not write it again). Next: count its lines.' }, tokens);
    const step = STEPS[accepted] ?? 'answer';
    accepted += 1;
    if (step === 'answer') return reply(res, script.wire, { text: 'report.md has 1 line.' }, tokens);
    return reply(res, script.wire, { call: { id: `${step}-1`, name: step, args: '{"path":"report.md"}' } }, tokens);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test server');
  return { baseURL: `http://127.0.0.1:${address.port}/v1`, exchanges };
}

/** LM Studio-style catalog, as the KERN bridge serves it: the loaded context is the window. */
function discovery(req: IncomingMessage, res: ServerResponse, window: number): void {
  if (req.url === '/api/v1/models') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      models: [{
        key: 'kern-27b-q3',
        loaded_instances: [{ id: 'kern-27b-q3', config: { context_length: window } }],
        max_context_length: 131_072,
        capabilities: { trained_for_tool_use: true },
      }],
    }));
    return;
  }
  res.writeHead(404);
  res.end();
}

function overflow(res: ServerResponse, script: ServerScript, tokens: number): void {
  res.writeHead(400, { 'Content-Type': 'application/json' });
  if (script.wire === 'local') {
    res.end(JSON.stringify({
      error: {
        code: 400,
        message: `request (${tokens} tokens) exceeds the available context size (${script.limit} tokens), try increasing it`,
        type: 'exceed_context_size_error',
        n_prompt_tokens: tokens,
        n_ctx: script.limit,
      },
    }));
    return;
  }
  res.end(JSON.stringify({
    error: {
      message: 'Your input exceeds the context window of this model. Please adjust your input and try again.',
      type: 'invalid_request_error',
      param: 'input',
      code: 'context_length_exceeded',
    },
  }));
}

function reply(
  res: ServerResponse,
  wire: Wire,
  out: { readonly text?: string; readonly call?: { id: string; name: string; args: string } },
  tokens: number,
): void {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const send = (event: unknown) => res.write(`data: ${JSON.stringify(event)}\n\n`);
  if (wire === 'local') {
    const chunk = (delta: object, finish: string | null) => ({
      id: 'c', object: 'chat.completion.chunk', created: 0, model: 'kern-27b-q3',
      choices: [{ index: 0, delta, finish_reason: finish }],
    });
    if (out.call) {
      send(chunk({ role: 'assistant', tool_calls: [{ index: 0, id: out.call.id, type: 'function', function: { name: out.call.name, arguments: out.call.args } }] }, null));
      send(chunk({}, 'tool_calls'));
    } else {
      send(chunk({ role: 'assistant', content: out.text ?? '' }, null));
      send(chunk({}, 'stop'));
    }
    send({ id: 'c', object: 'chat.completion.chunk', created: 0, model: 'kern-27b-q3', choices: [], usage: { prompt_tokens: tokens, completion_tokens: 40, total_tokens: tokens + 40 } });
    res.end('data: [DONE]\n\n');
    return;
  }
  const usage = { input_tokens: tokens, output_tokens: 40, input_tokens_details: { cached_tokens: 0 } };
  if (out.call) {
    const item = { type: 'function_call', id: `fc_${out.call.id}`, call_id: out.call.id, name: out.call.name, arguments: '' };
    send({ type: 'response.output_item.added', output_index: 0, item });
    send({ type: 'response.function_call_arguments.delta', output_index: 0, item_id: item.id, delta: out.call.args });
    const done = { ...item, arguments: out.call.args };
    send({ type: 'response.output_item.done', output_index: 0, item: done });
    send({ type: 'response.completed', response: { status: 'completed', output: [done], usage } });
  } else {
    send({ type: 'response.output_text.delta', delta: out.text ?? '' });
    send({ type: 'response.completed', response: { status: 'completed', output: [], usage } });
  }
  res.end('data: [DONE]\n\n');
}

function client(wire: Wire, baseURL: string, window: number): { provider: LLMProvider; model: string } {
  if (wire === 'local') {
    return { provider: localProviderDef.createClient({ baseURL, maxRetries: 0 }), model: 'kern-27b-q3' };
  }
  return {
    provider: openaiProviderDef.createClient({
      apiKey: 'sk-test',
      baseURL,
      maxRetries: 0,
      models: [{ id: 'api-model', contextWindow: window, maxOutputTokens: 1_000, supportsTools: true, supportsStreaming: true }],
    }),
    model: 'api-model',
  };
}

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

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'moxxy-mid-turn-wire-'));
  writes = 0;
  counts = 0;
  reportChars = 30_000;
});

afterEach(async () => {
  await session?.close();
  session = undefined;
  if (server) {
    const closing = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closing;
    server = undefined;
  }
  await removeDir(dir);
});

async function run(script: ServerScript): Promise<{ events: ReadonlyArray<MoxxyEvent>; log: ReadonlyArray<MoxxyEvent>; exchanges: Exchange[] }> {
  const { baseURL, exchanges } = await startServer(script);
  const { provider, model } = client(script.wire, baseURL, script.advertised ?? WINDOW);
  const s = createFakeSession({ provider, cwd: dir, plugins: [defaultModePlugin, tools(), segmentsCompactorPlugin] });
  session = s;
  const unsubscribe = s.log.subscribe((event) => {
    if (event.type === 'provider_request' && !s.autoApprove) return s.setAutoApprove(true);
  });
  const events = await collectTurn(s, PROMPT, { model });
  unsubscribe();
  return { events, log: s.log.slice(), exchanges };
}

function expectFinishedOnce(events: ReadonlyArray<MoxxyEvent>, log: ReadonlyArray<MoxxyEvent>): void {
  expect(writes).toBe(1);
  expect(counts).toBe(1);
  expect(events.some((e) => e.type === 'error' && e.kind === 'fatal')).toBe(false);
  const answers = events.filter((e) => e.type === 'assistant_message' && e.source === 'model');
  expect(answers.at(-1)).toMatchObject({ content: 'report.md has 1 line.' });
  const compaction = log.find((e) => e.type === 'compaction' && e.tokensSaved > 0);
  expect(compaction).toMatchObject({ withinTurn: true });
}

describe.each(['local', 'api'] as const)('one long request through the %s provider', (wire) => {
  it('sends the original user message after compacting finished steps with Auto-approve on', async () => {
    const { events, log, exchanges } = await run({ wire, limit: WINDOW });

    expect(exchanges.filter((x) => x.rejected)).toEqual([]);
    expectFinishedOnce(events, log);
    const content = wire === 'local' ? PROMPT : [{ type: 'input_text', text: PROMPT }];
    const work = exchanges.filter((exchange) => exchange.tools);
    expect(work).toHaveLength(3);
    for (const exchange of work) expect(exchange.messages).toContainEqual({ role: 'user', content });
    expect(await readFile(join(dir, 'report.md'), 'utf8')).toBe('report line\n');
  });

  it('recovers in the same turn when the server rejects a request the forecast let through', async () => {
    // The server holds less than its catalog advertises (24 000 advertised,
    // 8 000 accepted): a request the forecast fits in the advertised window is
    // refused, the server's word wins, the turn goes on.
    reportChars = 16_000;
    const { events, log, exchanges } = await run({ wire, limit: 8_000, advertised: 24_000 });

    expect(exchanges.filter((x) => x.rejected)).toHaveLength(1);
    expectFinishedOnce(events, log);
    const notice = events.find((e) => e.type === 'error' && e.kind === 'retryable');
    if (wire === 'local') {
      expect(notice).toMatchObject({ contextOverflow: { limitTokens: 8_000, requestedTokens: expect.any(Number) } });
    } else {
      expect(notice).toMatchObject({ contextOverflow: {} });
    }
  });
});
