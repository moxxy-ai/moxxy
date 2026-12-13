import { describe, expect, it } from 'vitest';
import { TurnQueue } from './turn-queue';

const prompts = (q: TurnQueue): string[] => q.list().map((t) => t.request.prompt);

describe('TurnQueue', () => {
  it('keeps messages in the order they were added and hands out the oldest first', () => {
    const q = new TurnQueue();
    q.add({ prompt: 'one' });
    q.add({ prompt: 'two' });
    q.add({ prompt: 'three' });
    expect(q.takeNext()?.request.prompt).toBe('one');
    expect(prompts(q)).toEqual(['two', 'three']);
  });

  it('gives every message its own id, also after the head was taken', () => {
    const q = new TurnQueue();
    const a = q.add({ prompt: 'a' });
    q.takeNext();
    const b = q.add({ prompt: 'b' });
    const c = q.add({ prompt: 'c' });
    expect(new Set([a.id, b.id, c.id]).size).toBe(3);
  });

  it('removes one message by id and leaves the rest in order', () => {
    const q = new TurnQueue();
    q.add({ prompt: 'a' });
    const b = q.add({ prompt: 'b' });
    q.add({ prompt: 'c' });
    q.remove(b.id);
    expect(prompts(q)).toEqual(['a', 'c']);
  });

  it('moves one message to the front for "send next"', () => {
    const q = new TurnQueue();
    q.add({ prompt: 'a' });
    q.add({ prompt: 'b' });
    const c = q.add({ prompt: 'c' });
    q.moveToFront(c.id);
    expect(prompts(q)).toEqual(['c', 'a', 'b']);
  });

  it('tells listeners after every change, and not for a no-op', () => {
    const q = new TurnQueue();
    const seen: string[][] = [];
    const off = q.onChange(() => seen.push(prompts(q)));
    const a = q.add({ prompt: 'a' });
    q.moveToFront(a.id);
    q.remove('missing');
    q.takeNext();
    q.takeNext();
    off();
    q.add({ prompt: 'after' });
    expect(seen).toEqual([['a'], []]);
  });

  it('describes queued messages for the window without the parts the window never sent', () => {
    const q = new TurnQueue();
    q.add({ prompt: 'look', model: 'm', attachments: [{ path: '/tmp/a.png', name: 'a.png' }] });
    expect(q.snapshot()).toEqual([
      { id: expect.any(String), prompt: 'look', attachments: [{ path: '/tmp/a.png', name: 'a.png' }] },
    ]);
  });
  it('tells the sender when its message leaves the queue unread', () => {
    const q = new TurnQueue();
    const outcomes: unknown[] = [];
    const a = q.add({ prompt: 'a', onSettled: (o) => outcomes.push(o) });
    q.add({ prompt: 'b', onSettled: (o) => outcomes.push(o) });
    q.remove(a.id);
    expect(outcomes).toEqual([
      { turnId: a.id, error: expect.stringContaining('taken out of the queue'), answer: null, unread: true },
    ]);
    q.clear('the chat was deleted');
    expect(q.size).toBe(0);
    expect(outcomes[1]).toMatchObject({ error: expect.stringContaining('the chat was deleted'), answer: null });
  });
});
