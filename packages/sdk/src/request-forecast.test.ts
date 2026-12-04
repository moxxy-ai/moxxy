import { describe, expect, it } from 'vitest';
import { z } from 'zod/v3';
import {
  asEventId,
  asSessionId,
  asTurnId,
  defineTool,
  forecastRequestTokens,
  type EventLogReader,
  type MoxxyEvent,
  type MoxxyEventOfType,
  type MoxxyEventType,
  type ProviderMessage,
  type TurnId,
} from './index.js';

/**
 * The size of the NEXT request decides whether it fits. Moxxy's old estimate
 * counted only the history at four characters per token, so a session on a
 * local model measured 63 607 tokens by the server while Moxxy thought 35 438,
 * and the request after one more tool result was rejected at 65 663 / 65 536.
 * The forecast starts from what the provider last measured and scales the new
 * request by the characters-per-token that measurement showed.
 */

const sid = asSessionId('s1');
const tid = asTurnId('t1');

describe('forecastRequestTokens', () => {
  it('counts instructions and tool definitions, not only the history, before any measurement', () => {
    const messages = [userText('x'.repeat(4_000))];
    const tool = defineTool({
      name: 'write_note',
      description: 'd'.repeat(8_000),
      inputSchema: z.object({ path: z.string() }),
      handler: async () => 'ok',
    });

    const without = forecastRequestTokens({ log: reader([]), provider: 'local', model: 'kern', request: { messages } });
    const withTools = forecastRequestTokens({
      log: reader([]),
      provider: 'local',
      model: 'kern',
      request: { messages, system: 's'.repeat(4_000), tools: [tool] },
    });

    expect(without.basis).toBe('estimated');
    expect(without.tokens).toBeGreaterThanOrEqual(1_000);
    expect(withTools.tokens - without.tokens).toBeGreaterThanOrEqual(3_000);
  });

  it('scales by what the provider last measured, so a dense tokenizer is not undercounted', () => {
    // The real session: the last request was 160 000 characters and the server
    // measured 63 607 prompt tokens (155 new + 63 452 read from its cache).
    const log = reader([
      event(0, { type: 'user_prompt', turnId: tid, source: 'user', text: 'Edytuj klasę Service' }),
      event(1, { type: 'provider_request', turnId: tid, source: 'system', provider: 'local', model: 'kern', requestChars: 160_000 }),
      event(2, {
        type: 'provider_response',
        turnId: tid,
        source: 'system',
        provider: 'local',
        model: 'kern',
        inputTokens: 155,
        cacheReadTokens: 63_452,
        outputTokens: 175,
      }),
    ]);
    // One more tool result later the request is 166 000 characters.
    const forecast = forecastRequestTokens({
      log,
      provider: 'local',
      model: 'kern',
      request: { messages: [userText('x'.repeat(166_000))] },
    });

    // Four characters per token would say 41 500, well inside a 65 536 window.
    expect(forecast.basis).toBe('measured');
    expect(forecast.tokens).toBeGreaterThan(65_536);
  });

  it('ignores a measurement taken on another model', () => {
    const log = reader([
      event(0, { type: 'provider_request', turnId: tid, source: 'system', provider: 'local', model: 'other', requestChars: 1_000 }),
      event(1, { type: 'provider_response', turnId: tid, source: 'system', provider: 'local', model: 'other', inputTokens: 900 }),
    ]);
    const forecast = forecastRequestTokens({
      log,
      provider: 'local',
      model: 'kern',
      request: { messages: [userText('x'.repeat(4_000))] },
    });
    expect(forecast.basis).toBe('estimated');
    expect(forecast.tokens).toBeLessThan(2_000);
  });

  it('calls the size an estimate after a compaction, but keeps the measured tokenizer density', () => {
    const log = reader([
      event(0, { type: 'user_prompt', turnId: tid, source: 'user', text: 'task' }),
      event(1, { type: 'provider_request', turnId: tid, source: 'system', provider: 'local', model: 'kern', requestChars: 10_000 }),
      // Measured at one token per two characters.
      event(2, { type: 'provider_response', turnId: tid, source: 'system', provider: 'local', model: 'kern', inputTokens: 5_000 }),
      event(3, {
        type: 'compaction',
        turnId: tid,
        source: 'compactor',
        compactor: 'segments',
        replacedRange: [0, 0],
        summary: 'summary',
        tokensSaved: 10,
      }),
    ]);
    const forecast = forecastRequestTokens({
      log,
      provider: 'local',
      model: 'kern',
      request: { messages: [userText('x'.repeat(4_000))] },
    });
    expect(forecast.basis).toBe('estimated');
    expect(forecast.tokens).toBeGreaterThanOrEqual(1_900);
  });

  it('does not let a measurement dominated by images inflate text beyond a token per character', () => {
    const log = reader([
      event(0, { type: 'provider_request', turnId: tid, source: 'system', provider: 'local', model: 'kern', requestChars: 1_000 }),
      event(1, { type: 'provider_response', turnId: tid, source: 'system', provider: 'local', model: 'kern', inputTokens: 40_000 }),
    ]);
    const forecast = forecastRequestTokens({
      log,
      provider: 'local',
      model: 'kern',
      request: { messages: [userText('x'.repeat(2_000))] },
    });
    expect(forecast.tokens).toBeLessThanOrEqual(2_000 + 64);
  });
});

function userText(text: string): ProviderMessage {
  return { role: 'user', content: [{ type: 'text', text }] };
}

function reader(events: ReadonlyArray<MoxxyEvent>): EventLogReader {
  return {
    length: events.length,
    at: (seq) => events.find((e) => e.seq === seq),
    slice: (from = 0, to = events.length) => events.slice(from, to),
    ofType: <T extends MoxxyEventType>(type: T): ReadonlyArray<MoxxyEventOfType<T>> =>
      events.filter((e): e is MoxxyEventOfType<T> => e.type === type),
    byTurn: (turnId: TurnId) => events.filter((e) => e.turnId === turnId),
    toJSON: () => events,
  };
}

function event(seq: number, partial: Record<string, unknown>): MoxxyEvent {
  return { id: asEventId(`e${seq}`), seq, ts: seq, sessionId: sid, ...partial } as unknown as MoxxyEvent;
}
