import { afterEach, describe, expect, it, vi } from 'vitest';

import { composerDraftStore, sendToSession } from './composerDraftStore';
import { connectionStore } from './useConnection';

afterEach(() => {
  // Drain any state these singleton stores carry between tests.
  composerDraftStore.takeDraft('ws-1');
  composerDraftStore.takeDraft('ws-2');
  composerDraftStore.consumeChatViewRequest();
  connectionStore.setActive(null);
  vi.restoreAllMocks();
});

const text = (value: string) => ({ text: value, attachments: [] });

describe('composerDraftStore', () => {
  it('prefill stages a per-workspace draft and raises the chat-view pulse', () => {
    composerDraftStore.prefill('ws-1', 'hello');
    expect(composerDraftStore.peekDraft('ws-1')).toEqual(text('hello'));
    expect(composerDraftStore.peekDraft('ws-2')).toBeNull();
    expect(composerDraftStore.peekChatViewRequest()).toBe(true);
  });

  it('peekDraft does not consume; takeDraft consumes once (idempotent)', () => {
    composerDraftStore.prefill('ws-1', 'x');
    expect(composerDraftStore.peekDraft('ws-1')).toEqual(text('x')); // peek leaves it
    expect(composerDraftStore.peekDraft('ws-1')).toEqual(text('x'));
    expect(composerDraftStore.takeDraft('ws-1')).toEqual(text('x')); // take returns + clears
    expect(composerDraftStore.takeDraft('ws-1')).toBeNull(); // second take → null
    expect(composerDraftStore.peekDraft('ws-1')).toBeNull();
  });

  it('consumeChatViewRequest clears the pulse', () => {
    composerDraftStore.prefill('ws-1', 'x');
    composerDraftStore.consumeChatViewRequest();
    expect(composerDraftStore.peekChatViewRequest()).toBe(false);
  });

  it('notifies subscribers on prefill and on take', () => {
    const fn = vi.fn();
    const unsub = composerDraftStore.subscribe(fn);
    composerDraftStore.prefill('ws-1', 'x');
    composerDraftStore.takeDraft('ws-1');
    expect(fn).toHaveBeenCalledTimes(2);
    unsub();
  });

  describe('giving messages back that were not sent', () => {
    const FILE = { path: '/a.txt', name: 'a.txt' };

    it('puts their texts and files in the field, one after another', () => {
      composerDraftStore.giveBack('ws-1', [
        { prompt: 'first', attachments: [FILE] },
        { prompt: '', attachments: [{ path: '/b.txt', name: 'b.txt' }] },
        { prompt: 'second' },
      ]);
      expect(composerDraftStore.takeDraft('ws-1')).toEqual({
        text: 'first\n\nsecond',
        attachments: [FILE, { path: '/b.txt', name: 'b.txt' }],
      });
    });

    it('does not bring the chat forward: nobody asked for it', () => {
      composerDraftStore.giveBack('ws-1', [{ prompt: 'x' }]);
      expect(composerDraftStore.peekChatViewRequest()).toBe(false);
    });

    it('loses neither what already waits for the field nor what is staged after it', () => {
      composerDraftStore.giveBack('ws-1', [{ prompt: 'first', attachments: [FILE] }]);
      composerDraftStore.giveBack('ws-1', [{ prompt: 'second' }]);
      composerDraftStore.prefill('ws-1', 'from an app');
      expect(composerDraftStore.takeDraft('ws-1')).toEqual({ text: 'first\n\nsecond\n\nfrom an app', attachments: [FILE] });
    });

    it('stages nothing when there is nothing to give back', () => {
      composerDraftStore.giveBack('ws-1', []);
      expect(composerDraftStore.peekDraft('ws-1')).toBeNull();
    });
  });

  it('dropWorkspace evicts a pending draft so it cannot leak after removal', () => {
    composerDraftStore.prefill('ws-1', 'staged');
    expect(composerDraftStore.peekDraft('ws-1')).toEqual(text('staged'));
    composerDraftStore.dropWorkspace('ws-1');
    expect(composerDraftStore.peekDraft('ws-1')).toBeNull();
    // A reused id starts clean — no stale text resurfaces.
    expect(composerDraftStore.takeDraft('ws-1')).toBeNull();
  });

  it('dropWorkspace is a no-op (no emit) when nothing is staged', () => {
    const fn = vi.fn();
    const unsub = composerDraftStore.subscribe(fn);
    composerDraftStore.dropWorkspace('ws-unknown');
    expect(fn).not.toHaveBeenCalled();
    unsub();
  });
});

describe('sendToSession', () => {
  it('is a no-op returning false when there is no active workspace', () => {
    connectionStore.setActive(null);
    expect(sendToSession({ text: 'hi' })).toBe(false);
    expect(composerDraftStore.peekChatViewRequest()).toBe(false);
  });

  it('prefills the ACTIVE workspace and returns true', () => {
    connectionStore.setActive('ws-1');
    expect(sendToSession({ text: 'hi' })).toBe(true);
    expect(composerDraftStore.peekDraft('ws-1')).toEqual(text('hi'));
  });

  it('folds title into a leading line; body unchanged without a title', () => {
    connectionStore.setActive('ws-1');
    sendToSession({ text: 'BODY', title: 'Redacted document' });
    expect(composerDraftStore.takeDraft('ws-1')).toEqual(text('Redacted document\n\nBODY'));

    sendToSession({ text: 'BODY' });
    expect(composerDraftStore.takeDraft('ws-1')).toEqual(text('BODY'));
  });
});
