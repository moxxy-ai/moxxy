import { describe, expect, it } from 'vitest';
import type { MoxxyEvent } from '@moxxy/sdk';
import { PlainTurnRenderer } from './plain-turn-renderer.js';

const ev = (partial: Record<string, unknown>): MoxxyEvent => partial as unknown as MoxxyEvent;

describe('PlainTurnRenderer', () => {
  it('drops the words of a failed request once the next one starts', () => {
    const r = new PlainTurnRenderer();
    r.accept(ev({ type: 'assistant_chunk', delta: 'The old ' }));
    r.accept(ev({ type: 'provider_request', provider: 'p', model: 'm' }));
    r.accept(ev({ type: 'assistant_chunk', delta: 'The new answer' }));
    expect(r.snapshot()).toBe('The new answer');
  });

  it('sends the path of a file an agent cites, and nothing of a citation still being written', () => {
    const r = new PlainTurnRenderer();
    r.accept(ev({ type: 'assistant_chunk', delta: 'Gotowe.\n\n:codex-file-citation{path="/Users/me/ra' }));
    expect(r.snapshot()).toBe('Gotowe.');
    r.accept(ev({ type: 'assistant_message', content: 'Gotowe.\n\n:codex-file-citation{path="/Users/me/raport.xlsx"}' }));
    expect(r.snapshot()).toBe('Gotowe.\n\n/Users/me/raport.xlsx');
  });
});
