import { describe, expect, it } from 'vitest';
import type { ProviderMessage } from '@moxxy/sdk';
import { toGatewayPrompt } from './messages.js';

const ANTHROPIC = 'anthropic/claude-haiku-4.5';
const OPENAI = 'openai/gpt-6.2-astra';

describe('toGatewayPrompt: instructions', () => {
  it('joins system messages and the request system text into instructions, in order', () => {
    const messages: ProviderMessage[] = [
      { role: 'system', content: [{ type: 'text', text: 'Base prompt.' }, { type: 'text', text: 'Skills list.' }] },
      { role: 'user', content: [{ type: 'text', text: 'hi' }] },
    ];
    const prompt = toGatewayPrompt({ model: OPENAI, messages, system: 'How Moxxy works.' });
    expect(prompt.instructions).toEqual([
      { role: 'system', content: 'Base prompt.\n\nSkills list.' },
      { role: 'system', content: 'How Moxxy works.' },
    ]);
    expect(prompt.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'hi' }] }]);
  });

  it('has no instructions when there is no system text', () => {
    const prompt = toGatewayPrompt({ model: OPENAI, messages: [{ role: 'user', content: [{ type: 'text', text: 'x' }] }] });
    expect(prompt.instructions).toEqual([]);
  });
});

describe('toGatewayPrompt: user content', () => {
  it('maps text, images, documents and audio', () => {
    const prompt = toGatewayPrompt({
      model: OPENAI,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'look' },
            { type: 'image', mediaType: 'image/png', data: 'aW1n' },
            { type: 'document', mediaType: 'application/pdf', data: 'cGRm', name: 'a.pdf' },
            { type: 'audio', mediaType: 'audio/wav', data: 'd2F2' },
          ],
        },
      ],
    });
    expect(prompt.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'look' },
          { type: 'image', image: 'aW1n', mediaType: 'image/png' },
          { type: 'file', data: 'cGRm', mediaType: 'application/pdf', filename: 'a.pdf' },
          { type: 'file', data: 'd2F2', mediaType: 'audio/wav' },
        ],
      },
    ]);
  });
});

describe('toGatewayPrompt: tool calls and results', () => {
  const history: ProviderMessage[] = [
    { role: 'user', content: [{ type: 'text', text: 'read it' }] },
    {
      role: 'assistant',
      content: [
        { type: 'text', text: 'Reading.' },
        { type: 'tool_use', id: 'call_1', name: 'read_file', input: { path: 'a.txt' } },
        { type: 'tool_use', id: 'call_2', name: 'list_dir', input: { path: '.' } },
      ],
    },
    {
      role: 'tool_result',
      content: [{ type: 'tool_result', toolUseId: 'call_1', content: 'hello' }],
    },
    {
      role: 'tool_result',
      content: [{ type: 'tool_result', toolUseId: 'call_2', content: 'no such dir', isError: true }],
    },
  ];

  it('maps tool_use to tool-call parts and results to one tool message with the tool names', () => {
    const prompt = toGatewayPrompt({ model: OPENAI, messages: history });
    expect(prompt.messages[1]).toEqual({
      role: 'assistant',
      content: [
        { type: 'text', text: 'Reading.' },
        { type: 'tool-call', toolCallId: 'call_1', toolName: 'read_file', input: { path: 'a.txt' } },
        { type: 'tool-call', toolCallId: 'call_2', toolName: 'list_dir', input: { path: '.' } },
      ],
    });
    expect(prompt.messages[2]).toEqual({
      role: 'tool',
      content: [
        { type: 'tool-result', toolCallId: 'call_1', toolName: 'read_file', output: { type: 'text', value: 'hello' } },
        {
          type: 'tool-result',
          toolCallId: 'call_2',
          toolName: 'list_dir',
          output: { type: 'error-text', value: 'no such dir' },
        },
      ],
    });
    expect(prompt.messages).toHaveLength(3);
  });

  it('puts images returned beside a tool result inside that result', () => {
    const prompt = toGatewayPrompt({
      model: OPENAI,
      messages: [
        history[1]!,
        {
          role: 'tool_result',
          content: [
            { type: 'tool_result', toolUseId: 'call_1', content: 'screenshot taken' },
            { type: 'image', mediaType: 'image/png', data: 'c2hvdA==' },
          ],
        },
      ],
    });
    expect(prompt.messages[1]).toEqual({
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'call_1',
          toolName: 'read_file',
          output: {
            type: 'content',
            value: [
              { type: 'text', text: 'screenshot taken' },
              { type: 'file', data: { type: 'data', data: 'c2hvdA==' }, mediaType: 'image/png' },
            ],
          },
        },
      ],
    });
  });
});

describe('toGatewayPrompt: reasoning replay', () => {
  it('replays this provider’s reasoning parts with their provider metadata, one part each', () => {
    const prompt = toGatewayPrompt({
      model: ANTHROPIC,
      messages: [
        {
          role: 'assistant',
          content: [
            {
              type: 'reasoning',
              text: 'first second',
              replayItems: [
                { provider: 'ai-gateway', item: { text: 'first ', providerOptions: { anthropic: { signature: 's1' } } } },
                { provider: 'ai-gateway', item: { text: 'second', providerOptions: { anthropic: { signature: 's2' } } } },
              ],
            },
            { type: 'text', text: 'done' },
          ],
        },
      ],
    });
    expect(prompt.messages[0]).toEqual({
      role: 'assistant',
      content: [
        { type: 'reasoning', text: 'first ', providerOptions: { anthropic: { signature: 's1' } } },
        { type: 'reasoning', text: 'second', providerOptions: { anthropic: { signature: 's2' } } },
        { type: 'text', text: 'done' },
      ],
    });
  });

  it('drops reasoning another provider produced, which this one cannot verify', () => {
    const prompt = toGatewayPrompt({
      model: ANTHROPIC,
      messages: [
        {
          role: 'assistant',
          content: [
            { type: 'reasoning', text: 'thought', signature: 'anthropic-direct-sig' },
            { type: 'text', text: 'answer' },
          ],
        },
      ],
    });
    expect(prompt.messages[0]).toEqual({ role: 'assistant', content: [{ type: 'text', text: 'answer' }] });
  });

  it('drops an assistant message that ends up empty', () => {
    const prompt = toGatewayPrompt({
      model: OPENAI,
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'a' }] },
        { role: 'assistant', content: [{ type: 'reasoning', text: 'foreign' }] },
        { role: 'user', content: [{ type: 'text', text: 'b' }] },
      ],
    });
    expect(prompt.messages.map((m) => m.role)).toEqual(['user', 'user']);
  });
});

describe('toGatewayPrompt: cache hints', () => {
  const messages: ProviderMessage[] = [
    { role: 'system', content: [{ type: 'text', text: 'sys' }] },
    { role: 'user', content: [{ type: 'text', text: 'one' }] },
    { role: 'assistant', content: [{ type: 'tool_use', id: 'c', name: 't', input: {} }] },
    { role: 'tool_result', content: [{ type: 'tool_result', toolUseId: 'c', content: 'r' }] },
  ];
  const cacheControl = { anthropic: { cacheControl: { type: 'ephemeral' } } };

  it('marks the hinted system and messages with Anthropic cache control on Anthropic models', () => {
    const prompt = toGatewayPrompt({
      model: ANTHROPIC,
      messages,
      cacheHints: [{ target: 'system' }, { target: { messageIndex: 1 } }, { target: { messageIndex: 3 } }],
    });
    expect(prompt.instructions.at(-1)?.providerOptions).toEqual(cacheControl);
    expect(prompt.messages[0]?.providerOptions).toEqual(cacheControl);
    expect(prompt.messages[1]?.providerOptions).toBeUndefined();
    expect(prompt.messages[2]?.providerOptions).toEqual(cacheControl);
    expect(prompt.cacheTools).toBe(false);
  });

  it('reports a tools hint for the tool mapping', () => {
    const prompt = toGatewayPrompt({ model: ANTHROPIC, messages, cacheHints: [{ target: 'tools' }] });
    expect(prompt.cacheTools).toBe(true);
  });

  it('leaves other vendors’ requests unmarked: they cache by themselves', () => {
    const prompt = toGatewayPrompt({
      model: OPENAI,
      messages,
      cacheHints: [{ target: 'system' }, { target: 'tools' }, { target: { messageIndex: 1 } }],
    });
    expect(prompt.instructions.at(-1)?.providerOptions).toBeUndefined();
    expect(prompt.messages.every((m) => m.providerOptions === undefined)).toBe(true);
    expect(prompt.cacheTools).toBe(false);
  });
});

describe('toGatewayPrompt: a model that reads text only', () => {
  const textOnly = { images: false, documents: false, audio: false };

  it('sends a note in place of an image the person attached', () => {
    const prompt = toGatewayPrompt({
      model: 'nvidia/nemotron-3.5-lightning-free',
      accepts: textOnly,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'what is this?' },
            { type: 'image', mediaType: 'image/png', data: 'aW1n' },
            { type: 'document', mediaType: 'application/pdf', data: 'cGRm', name: 'a.pdf' },
          ],
        },
      ],
    });
    expect(prompt.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'what is this?' },
          { type: 'text', text: '[An image was left out: this model reads text only.]' },
          { type: 'text', text: '[A document (a.pdf) was left out: this model cannot read it.]' },
        ],
      },
    ]);
  });

  it('keeps a screenshot out of a tool result and says so in it', () => {
    const prompt = toGatewayPrompt({
      model: 'nvidia/nemotron-3.5-lightning-free',
      accepts: textOnly,
      messages: [
        { role: 'assistant', content: [{ type: 'tool_use', id: 'c1', name: 'computer_screenshot', input: {} }] },
        {
          role: 'tool_result',
          content: [
            { type: 'tool_result', toolUseId: 'c1', content: 'screenshot taken' },
            { type: 'image', mediaType: 'image/png', data: 'c2hvdA==' },
          ],
        },
      ],
    });
    expect(prompt.messages[1]).toEqual({
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'c1',
          toolName: 'computer_screenshot',
          output: { type: 'text', value: 'screenshot taken\n\n[An image was left out: this model reads text only.]' },
        },
      ],
    });
  });
});
