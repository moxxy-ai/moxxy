import { readSessionEventPage } from '@moxxy/core';
import type { ContextCandidate } from '@moxxy/desktop-ipc-contract';
import type { ChatContext } from '@moxxy/sdk';
import type { DeskStore } from '../desks.js';

async function sourceChat(desks: DeskStore, recipient: string, sourceId: string) {
  const desk = await desks.deskForSession(recipient);
  const source = desk?.sessions.find((s) => s.id === sourceId);
  if (!source || recipient === sourceId) throw new Error('Choose another chat in this workspace.');
  return source;
}

/** Never send raw log entries, attachments or intermediate tool rounds to the picker. */
async function messages(sourceId: string): Promise<ContextCandidate[]> {
  const { events } = await readSessionEventPage(sourceId, { before: null, limit: 400 });
  const result: ContextCandidate[] = [];
  for (const event of events) {
    if (event.sessionId !== sourceId) continue;
    const { id, turnId } = event;
    if (event.type === 'user_prompt' && !event.origin && event.text.trim()) {
      result.push({ id, turnId, who: 'person', text: event.text });
    } else if (event.type === 'assistant_message' && event.stopReason === 'end_turn' && event.content.trim()) {
      result.push({ id, turnId, who: 'agent', text: event.content });
    }
  }
  return result.reverse();
}

export async function chatContextMessages(desks: DeskStore, recipient: string, sourceId: string) {
  await sourceChat(desks, recipient, sourceId);
  return messages(sourceId);
}

/** A draft can outlive a move or rename. Verify the selected text and use the current name. */
export async function verifyContexts(desks: DeskStore | undefined, recipient: string, parts: readonly ChatContext[]) {
  if (!desks) throw new Error('Cannot check the workspace for this quote.');
  const sources = new Map<string, { name: string; messages: ContextCandidate[] }>();
  const verified: ChatContext[] = [];
  for (const part of parts) {
    let source = sources.get(part.sessionId);
    if (!source) {
      const chat = await sourceChat(desks, recipient, part.sessionId);
      source = { name: chat.name, messages: await messages(chat.id) };
      sources.set(chat.id, source);
    }
    if (!part.text.trim() || !source.messages.some((m) => m.turnId === part.turnId && m.text.includes(part.text))) {
      throw new Error('This message is no longer available. Choose the quote again.');
    }
    verified.push({ ...part, name: source.name });
  }
  return verified;
}
