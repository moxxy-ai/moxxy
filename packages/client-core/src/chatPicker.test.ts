import { describe, expect, it } from 'vitest';
import { chatOptions, hashQueryAt, insertHash } from './chatPicker.js';
import { chatMentionsStore } from './chatMentions.js';

const sessions = [
  { id: 's-a', name: 'Release planning' },
  { id: 's-b', name: 'Test review' },
  { id: 's-c', name: 'Przegląd testów' },
  { id: 's-d', name: 'Notes' },
  { id: 's-e1234567', name: 'Notes' },
];

describe('the # menu', () => {
  it('finds the # word the caret is in, and none elsewhere', () => {
    expect(hashQueryAt('ask #Te', 7)).toEqual({ start: 4, end: 7, query: 'Te' });
    expect(hashQueryAt('ask #', 5)).toEqual({ start: 4, end: 5, query: '' });
    expect(hashQueryAt('issue#12', 8)).toBeNull();
    expect(hashQueryAt('ask Te', 6)).toBeNull();
  });

  it('offers the other chats of the workspace, not this one, matching without accents', () => {
    expect(chatOptions(sessions, 's-a', 'test').map((o) => o.id)).toEqual(['s-b', 's-c']);
    expect(chatOptions(sessions, 's-a', 'przeglad').map((o) => o.id)).toEqual(['s-c']);
    expect(chatOptions(sessions, 's-b', '').map((o) => o.id)).not.toContain('s-b');
  });

  it('tells two chats with one name apart', () => {
    const notes = chatOptions(sessions, 's-a', 'notes');
    expect(notes.map((o) => o.description)).toEqual(['id s-d', 'id s-e12345']);
  });

  it('puts #name and a space in, the caret after them', () => {
    expect(insertHash('ask #Te now', { start: 4, end: 7, query: 'Te' }, 'Test review')).toEqual({
      text: 'ask #Test review now',
      caret: 17,
    });
    expect(insertHash('ask #Te', { start: 4, end: 7, query: 'Te' }, 'Test review')).toEqual({
      text: 'ask #Test review ',
      caret: 17,
    });
  });
});

describe('the chats a message points to', () => {
  it('keeps both picked ids when the two mentions have the same spelling', () => {
    const ws = 'chat-duplicates';
    chatMentionsStore.add(ws, { sessionId: 'a', name: 'Docs', joined: false });
    chatMentionsStore.add(ws, { sessionId: 'b', name: 'Docs', joined: false });
    expect(chatMentionsStore.take(ws, '#Docs and #Docs')).toEqual([
      { sessionId: 'a', name: 'Docs' }, { sessionId: 'b', name: 'Docs' },
    ]);
  });

  it('recognises a later complete mention after a longer word and ignores a URL fragment', () => {
    const ws = 'chat-boundaries';
    chatMentionsStore.add(ws, { sessionId: 'n', name: 'Notes', joined: false });
    chatMentionsStore.add(ws, { sessionId: 'q', name: 'QA', joined: false });
    expect(chatMentionsStore.take(ws, 'see /reports#QA and #Notes2026, ask #Notes.')).toEqual([
      { sessionId: 'n', name: 'Notes' },
    ]);
  });

  it('uses the longest picked name when another picked name is its prefix', () => {
    const ws = 'chat-prefix';
    chatMentionsStore.add(ws, { sessionId: 'a', name: 'Test', joined: false });
    chatMentionsStore.add(ws, { sessionId: 'b', name: 'Test review', joined: false });
    expect(chatMentionsStore.take(ws, '#Test review check this.')).toEqual([{ sessionId: 'b', name: 'Test review' }]);
  });

  it('keeps a picked chat only while its #name is still in the text, and a joined one always', () => {
    const ws = 'ws-mentions-1';
    chatMentionsStore.add(ws, { sessionId: 's-b', name: 'Test review', joined: false });
    chatMentionsStore.add(ws, { sessionId: 's-d', name: 'Notes', joined: false });
    chatMentionsStore.add(ws, { sessionId: 's-c', name: 'Przegląd testów', joined: true });
    chatMentionsStore.add(ws, { sessionId: 's-b', name: 'Test review', joined: false });
    expect(chatMentionsStore.take(ws, 'ask #Test review and #Note')).toEqual([
      { sessionId: 's-b', name: 'Test review' },
      { sessionId: 's-c', name: 'Przegląd testów' },
    ]);
    expect(chatMentionsStore.get(ws)).toEqual([]);
  });

  it('drops a joined chat when the person removes it', () => {
    const ws = 'ws-mentions-2';
    chatMentionsStore.add(ws, { sessionId: 's-c', name: 'Przegląd testów', joined: true });
    chatMentionsStore.remove(ws, 's-c');
    expect(chatMentionsStore.take(ws, 'hi')).toEqual([]);
  });
});
