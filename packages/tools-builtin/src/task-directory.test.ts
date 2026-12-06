import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod/v3';
import {
  definePlugin,
  defineTool,
  zodToJsonSchema,
  type LLMProvider,
  type MoxxyEvent,
  type Plugin,
  type ProviderEvent,
  type ProviderRequest,
} from '@moxxy/sdk';
import { collectTurn, type Session } from '@moxxy/core';
import { createFakeSession, textReply, toolUseReply } from '@moxxy/testing';
import { defaultModePlugin } from '@moxxy/mode-default';
import { segmentsCompactorPlugin } from '@moxxy/compactor-segments';
import { summarizeCompactorPlugin } from '@moxxy/compactor-summarize';
import { bashTool } from './bash.js';
import { readTool } from './read.js';

/**
 * A chat that works in its own copy of a project, outside the workspace folder,
 * as the KRS benchmark did: the copy is chosen for the chat (not written in the
 * request), the turn is long enough to be compacted twice, and the summaries
 * name only relative paths. After that the model must still be told the copy's
 * full path, and a real command with a relative path must read the copy's file,
 * not the workspace's file of the same name.
 *
 * Real session, default mode, compactors and Bash/Read tools; only the model
 * server is scripted. It measures a request at two characters per token, like
 * a dense local tokenizer, so big tool results force mid-turn compaction.
 */

const WINDOW = 12_000;
const CHARS_PER_TOKEN = 2;
const PROMPT = 'Check notes.txt and tell me what it says.';
/** The hand-off note the model writes: relative paths only, as KERN's did. */
const SUMMARY = 'Done: ran the big step (do not repeat it). Next: read notes.txt and report what it says.';

class ModelServer implements LLMProvider {
  readonly name = 'local';
  readonly models = [
    { id: 'kern', contextWindow: WINDOW, maxOutputTokens: 1_000, supportsTools: true, supportsStreaming: true },
  ];
  /** Accepted requests that offered tools: the agent's own steps. */
  readonly work: ProviderRequest[] = [];
  /** Accepted requests without tools: summaries. */
  readonly summaries: ProviderRequest[] = [];
  readonly rejected: number[] = [];

  constructor(private readonly steps: ReadonlyArray<ReadonlyArray<ProviderEvent>>) {}

  async *stream(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    const tokens = Math.ceil(requestChars(req) / CHARS_PER_TOKEN);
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
    let reply: ReadonlyArray<ProviderEvent>;
    if ((req.tools?.length ?? 0) > 0) {
      reply = this.steps[this.work.length] ?? textReply('(script exhausted)');
      this.work.push(req);
    } else {
      this.summaries.push(req);
      reply = textReply(SUMMARY);
    }
    for (const event of reply) {
      if (event.type === 'message_start') continue;
      if (event.type === 'message_end') {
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

/** Instruction text of a request: the system field and system-role messages. */
function instructionsOf(req: ProviderRequest): string {
  const fromMessages = req.messages
    .filter((m) => m.role === 'system')
    .flatMap((m) => m.content)
    .map((b) => (b.type === 'text' ? b.text : ''));
  return [req.system ?? '', ...fromMessages].join('\n');
}

/** A step whose result is big enough that the next request must be compacted first. */
const bigStep = definePlugin({
  name: '@moxxy/test-big-step',
  version: '0.0.0',
  tools: [
    defineTool({
      name: 'big_step',
      description: 'Run one step of the work and return its long log.',
      inputSchema: z.object({ part: z.number() }),
      handler: async (input) => `part ${input.part} done. Log follows:\n${'x'.repeat(30_000)}`,
    }),
  ],
});

const realTools: Plugin = definePlugin({ name: '@moxxy/test-real-tools', version: '0.0.0', tools: [bashTool, readTool] });

let workspace: string;
let copy: string;
let session: Session | undefined;

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'moxxy-workspace-'));
  // The copy lives outside the workspace folder, as the benchmark copy did.
  const copyParent = await mkdtemp(join(tmpdir(), 'moxxy-benchmark-'));
  copy = join(copyParent, 'Kern');
  await mkdir(copy);
  await writeFile(join(workspace, 'notes.txt'), 'notes of the WORKSPACE\n');
  await writeFile(join(copy, 'notes.txt'), 'notes of the COPY\n');
});

afterEach(async () => {
  await session?.close();
  session = undefined;
  await removeDir(workspace);
  await removeDir(join(copy, '..'));
});

function sessionWith(server: ModelServer, compactor: Plugin, compactorName: string): Session {
  const s = createFakeSession({
    provider: server,
    cwd: workspace,
    plugins: [defaultModePlugin, realTools, bigStep, compactor],
  });
  s.compactors.setActive(compactorName);
  session = s;
  return s;
}

const compactions = (events: ReadonlyArray<MoxxyEvent>) =>
  events.filter((e): e is Extract<MoxxyEvent, { type: 'compaction' }> => e.type === 'compaction' && e.tokensSaved > 0);

function toolOutput(events: ReadonlyArray<MoxxyEvent>, callId: string): string {
  const result = events.find((e) => e.type === 'tool_result' && e.callId === callId);
  if (result?.type !== 'tool_result') throw new Error(`no result for ${callId}`);
  return typeof result.output === 'string' ? result.output : JSON.stringify(result.output ?? result.error);
}

describe.each([
  ['segments', segmentsCompactorPlugin],
  ['summarize-old-turns', summarizeCompactorPlugin],
] as const)('a chat with its own task directory on the %s compactor', (name, plugin) => {
  it('keeps the full request and chat directory across two compactions when Auto-approve is switched mid-turn', async () => {
    const oldPrompt = 'Summarize the archived notes.';
    const currentPrompt = 'Check notes.txt and report its contents verbatim.\n\nPreserve line breaks. Use only relative paths.';
    const server = new ModelServer([
      textReply('archived entry\n'.repeat(200)),
      toolUseReply('big_step', { part: 1 }, 'big-1'),
      toolUseReply('big_step', { part: 2 }, 'big-2'),
      toolUseReply('Bash', { command: 'cat notes.txt' }, 'cat-1'),
      toolUseReply('Read', { file_path: 'notes.txt' }, 'read-1'),
      textReply('The notes are the copy notes.'),
    ]);
    const s = sessionWith(server, plugin, name);
    await s.setWorkingDirectory(copy);
    await collectTurn(s, oldPrompt, { model: 'kern' });
    const unsubscribe = s.log.subscribe((event) => {
      if (event.type === 'tool_call_requested' && event.callId === 'big-1') return s.setAutoApprove(true);
    });
    const events = await collectTurn(s, currentPrompt, { model: 'kern' });
    unsubscribe();

    expect(events.filter((e) => e.type === 'user_prompt')).toHaveLength(1);
    expect(s.autoApprove).toBe(true);
    expect(server.rejected).toEqual([]);
    // A summary that quotes the prompt cannot stand in for its own user message.
    const requests = server.work.slice(1);
    expect(requests).toHaveLength(5);
    for (const [step, req] of requests.entries()) {
      const verbatim = req.messages.filter((m) =>
        m.role === 'user' && m.content.length === 1 && m.content[0]?.type === 'text' && m.content[0].text === currentPrompt,
      );
      expect(verbatim, `original user message at work request ${step + 1}`).toHaveLength(1);
      expect(instructionsOf(req).split('\n')).toContain(`Working directory: ${copy}`);
    }

    const done = compactions(s.log.slice());
    const [old, firstSteps, secondSteps] = done;
    expect(done).toHaveLength(3);
    const [oldRequest, currentRequest] = s.log.ofType('user_prompt');
    if (!old || !firstSteps || !secondSteps || !oldRequest || !currentRequest) {
      throw new Error('missing turn or compaction');
    }
    expect(old.replacedRange[0]).toBeLessThanOrEqual(oldRequest.seq);
    expect(old.replacedRange[1]).toBeGreaterThanOrEqual(oldRequest.seq);
    expect(old.replacedRange[1]).toBeLessThan(currentRequest.seq);
    for (const [index, compaction] of [firstSteps, secondSteps].entries()) {
      expect(compaction.withinTurn).toBe(true);
      expect(compaction.turnId).toBe(currentRequest.turnId);
      expect(compaction.replacedRange[0]).toBeGreaterThan(currentRequest.seq);
      const result = events.find((e) => e.type === 'tool_result' && e.callId === `big-${index + 1}`);
      if (!result) throw new Error('missing completed step');
      expect(result.seq).toBeGreaterThanOrEqual(compaction.replacedRange[0]);
      expect(result.seq).toBeLessThanOrEqual(compaction.replacedRange[1]);
      // The immediately following work request carries this particular summary.
      expect(requests[index + 1]?.messages).toContainEqual({
        role: 'user',
        content: [{ type: 'text', text: expect.stringContaining(compaction.summary) }],
      });
    }
    for (const c of done) expect(c.summary).not.toContain(copy);

    // A real command and a real read with a relative path got the copy's file.
    expect(toolOutput(events, 'cat-1')).toContain('notes of the COPY');
    expect(toolOutput(events, 'cat-1')).not.toContain('WORKSPACE');
    expect(toolOutput(events, 'read-1')).toContain('notes of the COPY');

    // The agent finished without the person naming the directory again.
    expect(events.some((e) => e.type === 'error' && e.kind === 'fatal')).toBe(false);
    const answers = events.filter((e) => e.type === 'assistant_message' && e.source === 'model');
    expect(answers.at(-1)).toMatchObject({ content: 'The notes are the copy notes.' });
    expect(s.getInfo().workingDirectory).toBe(copy);
  });
});

describe('the working directory of a chat', () => {
  it('is the workspace folder until the chat gets its own, and the model is told so', async () => {
    const server = new ModelServer([
      toolUseReply('Bash', { command: 'cat notes.txt' }, 'cat-1'),
      textReply('workspace notes'),
    ]);
    const s = sessionWith(server, segmentsCompactorPlugin, 'segments');

    const events = await collectTurn(s, PROMPT, { model: 'kern' });

    expect(s.getInfo().workingDirectory).toBeNull();
    expect(instructionsOf(server.work[0] as ProviderRequest)).toContain(workspace);
    expect(toolOutput(events, 'cat-1')).toContain('notes of the WORKSPACE');
  });

  it('keeps a one-off cd to that command alone', async () => {
    const server = new ModelServer([
      toolUseReply('Bash', { command: `cd "${workspace}" && cat notes.txt` }, 'cd-1'),
      toolUseReply('Bash', { command: 'cat notes.txt' }, 'cat-1'),
      textReply('done'),
    ]);
    const s = sessionWith(server, segmentsCompactorPlugin, 'segments');
    await s.setWorkingDirectory(copy);

    const events = await collectTurn(s, PROMPT, { model: 'kern' });

    expect(toolOutput(events, 'cd-1')).toContain('notes of the WORKSPACE');
    expect(toolOutput(events, 'cat-1')).toContain('notes of the COPY');
  });

  it('goes back to the workspace folder when the chat setting is cleared', async () => {
    const server = new ModelServer([toolUseReply('Bash', { command: 'cat notes.txt' }, 'cat-1'), textReply('ok')]);
    const s = sessionWith(server, segmentsCompactorPlugin, 'segments');
    await s.setWorkingDirectory(copy);
    await s.setWorkingDirectory(null);

    const events = await collectTurn(s, PROMPT, { model: 'kern' });

    expect(s.getInfo().workingDirectory).toBeNull();
    expect(toolOutput(events, 'cat-1')).toContain('notes of the WORKSPACE');
  });
});
