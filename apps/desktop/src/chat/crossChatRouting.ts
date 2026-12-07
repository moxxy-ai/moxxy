/**
 * Cross-chat routing: when a composer draft contains a `#` token that matches
 * another session in the same workspace, the message is routed to that session
 * instead of the current one. The target session runs one round, and the
 * sender's chat receives the attributed result (a synthetic user_prompt +
 * assistant_message pair) so the sender can see what was asked and answered.
 *
 * The routing is explicit: only a `#` token that matches a session triggers
 * it. A plain `#123` (no matching session) sends normally.
 */

import { api, chatStore } from '@moxxy/client-core';
import type { MoxxyEvent } from '@moxxy/sdk';

/** The `#` token in a draft that matches a session, or null when none matches. */
export function matchHashToken(
  draft: string,
  sessions: ReadonlyArray<{ id: string; name: string }>,
  currentId: string,
): { sessionId: string; sessionName: string; token: string } | null {
  // Find the first `#` in the draft, then match the longest session name that
  // starts after it (case-insensitive, allowing spaces in names). This handles
  // `#agent A` (with a space) as well as `#agentA`.
  const hashIndex = draft.indexOf('#');
  if (hashIndex === -1) return null;
  const afterHash = draft.slice(hashIndex + 1);
  const lowerAfter = afterHash.toLowerCase();
  let best: { sessionId: string; sessionName: string; token: string } | null = null;
  for (const s of sessions) {
    if (s.id === currentId) continue;
    const nameLower = s.name.toLowerCase();
    if (lowerAfter.startsWith(nameLower)) {
      if (!best || nameLower.length > best.token.length) {
        best = { sessionId: s.id, sessionName: s.name, token: s.name };
      }
    }
  }
  return best;
}

/** Remove the `#` token from the draft, leaving the rest of the message. */
export function stripHashToken(draft: string, token: string): string {
  // Remove the first occurrence of `#token` (with optional trailing space).
  const pattern = new RegExp(`#${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*`, 'u');
  return draft.replace(pattern, '').trim();
}

/**
 * Route a message to another session: run one round in the target, collect
 * the assistant's response, and inject it into the sender's chat as a
 * synthetic user_prompt + assistant_message pair.
 *
 * Returns the assistant's response text, or null on failure.
 */
export async function routeToSession(
  senderWorkspaceId: string,
  senderSessionName: string,
  targetSessionId: string,
  prompt: string,
): Promise<string | null> {
  // Subscribe to the target session's events to collect the assistant's response.
  let responseText = '';
  let turnId: string | null = null;

  const unsubscribe = api().subscribe(
    'runner.event',
    ({ workspaceId, event }: { workspaceId: string; event: MoxxyEvent }) => {
      if (workspaceId !== targetSessionId) return;
      if (event.type === 'assistant_message') {
        responseText += (event as { content?: string }).content ?? '';
      }
    },
  );

  try {
    // Bring up the target session's runner if it isn't running yet — a session
    // that was never foregrounded has no runner, and `session.runTurn` would
    // fail without one.
    await api().invoke('session.ensureRunner', { workspaceId: targetSessionId });

    // The target's chat shows it received a message from the sender: a
    // synthetic user_prompt attributed to the sender session.
    const now = Date.now();
    const receivedPrompt: MoxxyEvent = {
      type: 'user_prompt',
      text: `[from ${senderSessionName}] ${prompt}`,
      id: `synth-route-received:${targetSessionId}:${now}`,
      seq: now,
      ts: now,
      sessionId: targetSessionId,
      turnId: `synth-${now}`,
      source: 'user',
    } as unknown as MoxxyEvent;
    chatStore.dispatch(targetSessionId, { type: 'event', event: receivedPrompt });

    const result = await api().invoke('session.runTurn', {
      workspaceId: targetSessionId,
      prompt,
    });
    turnId = result.turnId;

    // Wait for the turn to complete.
    await new Promise<void>((resolve) => {
      const offComplete = api().subscribe(
        'runner.turn.complete',
        ({ workspaceId: wid, turnId: tid }: { workspaceId: string; turnId: string }) => {
          if (wid === targetSessionId && tid === turnId) {
            offComplete();
            resolve();
          }
        },
      );
    });

    // Inject the attributed result into the sender's chat.
    const now2 = Date.now();
    const syntheticPrompt: MoxxyEvent = {
      type: 'user_prompt',
      text: prompt,
      id: `synth-route-prompt:${turnId}`,
      seq: now2,
      ts: now2,
      sessionId: senderWorkspaceId,
      turnId: turnId ?? `synth-${now2}`,
      source: 'user',
    } as unknown as MoxxyEvent;

    const syntheticResponse: MoxxyEvent = {
      type: 'assistant_message',
      content: responseText || '(no response)',
      stopReason: 'end_turn',
      id: `synth-route-response:${turnId}`,
      seq: now2 + 1,
      ts: now2 + 1,
      sessionId: senderWorkspaceId,
      turnId: turnId ?? `synth-${now2}`,
      source: 'model',
    } as unknown as MoxxyEvent;

    chatStore.dispatch(senderWorkspaceId, { type: 'event', event: syntheticPrompt });
    chatStore.dispatch(senderWorkspaceId, { type: 'event', event: syntheticResponse });

    return responseText || null;
  } catch (e) {
    // On failure, inject an error notice into the sender's chat.
    const now = Date.now();
    const errorNotice: MoxxyEvent = {
      type: 'error',
      kind: 'fatal',
      message: e instanceof Error ? e.message : String(e),
      id: `synth-route-error:${now}`,
      seq: now,
      ts: now,
      sessionId: senderWorkspaceId,
      turnId: `synth-${now}`,
    } as unknown as MoxxyEvent;
    chatStore.dispatch(senderWorkspaceId, { type: 'event', event: errorNotice });
    return null;
  } finally {
    unsubscribe();
  }
}