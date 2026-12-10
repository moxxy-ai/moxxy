/**
 * The whole Moxxy harness on this provider: a real Session, the default mode,
 * a real tool and permission flow. Only the Gateway behind the AI SDK is
 * replaced (`MockLanguageModelV4`, the AI SDK's own test model).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { LanguageModelV4CallOptions, LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { z } from 'zod/v3';
import { autoAllowResolver, collectTurn, Session, silentLogger } from '@moxxy/core';
import { defaultModePlugin } from '@moxxy/mode-default';
import { definePlugin, defineProvider, defineTool, withAgentConduct } from '@moxxy/sdk';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { AiGatewayProvider } from './provider.js';

const MODEL = 'anthropic/claude-haiku-4.5';
const done = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 3, text: 3, reasoning: 0 } };

let tmp: string;
beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'mox-ai-gateway-'));
});
afterEach(async () => {
  await removeDir(tmp);
});

function scriptedGateway(): MockLanguageModelV4 {
  const turns: LanguageModelV4StreamPart[][] = [
    [
      { type: 'stream-start', warnings: [] },
      { type: 'tool-call', toolCallId: 'call_1', toolName: 'greet', input: '{"name":"world"}' },
      { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_use' }, usage: done },
    ],
    [
      { type: 'stream-start', warnings: [] },
      { type: 'text-start', id: 't' },
      { type: 'text-delta', id: 't', delta: 'Greeted.' },
      { type: 'finish', finishReason: { unified: 'stop', raw: 'end_turn' }, usage: done },
    ],
  ];
  let call = 0;
  return new MockLanguageModelV4({
    provider: 'gateway',
    modelId: MODEL,
    doStream: async () => ({ stream: simulateReadableStream({ chunks: turns[call++] ?? turns[1]! }) }),
  });
}

describe('Moxxy harness on the AI Gateway provider', () => {
  it('runs a tool turn: the harness executes the tool and the model gets the result back', async () => {
    const gatewayModel = scriptedGateway();
    let handlerRuns = 0;
    const session = new Session({ cwd: tmp, logger: silentLogger, permissionResolver: autoAllowResolver });
    session.pluginHost.registerStatic(
      definePlugin({
        name: 'ai-gateway-under-test',
        providers: [
          defineProvider({
            name: 'ai-gateway',
            models: [],
            createClient: () =>
              new AiGatewayProvider({
                apiKey: 'k',
                languageModel: () => gatewayModel,
                loadCatalog: async () => [
                  { id: MODEL, type: 'language', context_window: 200_000, max_tokens: 64_000, tags: ['tool-use'] },
                ],
              }),
          }),
        ],
      }),
    );
    session.providers.setActive('ai-gateway', { model: MODEL });
    session.pluginHost.registerStatic(defaultModePlugin);
    // The same hook the CLI and desktop register for every provider call.
    session.pluginHost.registerStatic(
      definePlugin({ name: 'agent-conduct', hooks: { onBeforeProviderCall: withAgentConduct } }),
    );
    session.pluginHost.registerStatic(
      definePlugin({
        name: 'tools-under-test',
        tools: [
          defineTool({
            name: 'greet',
            description: 'Greet someone.',
            inputSchema: z.object({ name: z.string() }),
            handler: ({ name }) => {
              handlerRuns += 1;
              return `Hello, ${name}!`;
            },
          }),
        ],
      }),
    );

    const events = await collectTurn(session, 'greet the world');

    const requested = events.find((e) => e.type === 'tool_call_requested');
    expect(requested).toMatchObject({ name: 'greet', input: { name: 'world' }, callId: 'call_1' });
    expect(handlerRuns).toBe(1);
    expect(events.some((e) => e.type === 'assistant_message' && e.content.includes('Greeted.'))).toBe(true);

    expect(gatewayModel.doStreamCalls).toHaveLength(2);
    const second: LanguageModelV4CallOptions = gatewayModel.doStreamCalls[1]!;
    const toolMessage = second.prompt.find((m) => m.role === 'tool');
    expect(toolMessage?.content).toEqual([
      expect.objectContaining({
        type: 'tool-result',
        toolCallId: 'call_1',
        toolName: 'greet',
        output: { type: 'text', value: 'Hello, world!' },
      }),
    ]);
    const system = second.prompt.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
    expect(system).toContain('## How Moxxy works');
  });
});
