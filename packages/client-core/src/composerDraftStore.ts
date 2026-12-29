import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { TurnContent } from './chatStore.js';
import { createListenerSet } from './externalStore.js';
import { connectionStore } from './useConnection.js';

/**
 * The "send to chat" seam.
 *
 * A surface OUTSIDE the chat view (today: a desktop "app" like the document
 * anonymizer; tomorrow: a sandboxed app via the SDK `session.send` bridge
 * method) can hand a payload to the user's ACTIVE session without copy+paste.
 * The behaviour is REVIEW-IN-COMPOSER: the text is prefilled into that
 * session's composer and the chat view is shown, so the user reviews/edits it
 * and presses Send. Nothing reaches the model until the user sends — that
 * review step is the consent gate.
 *
 * Messages a chat did not take come back the same way ({@link
 * ComposerDraftStore.giveBack}), so an unsent text is never lost.
 *
 * This is a hand-rolled module store (mirrors {@link ./askStore}) backing
 * React's `useSyncExternalStore`: a per-workspace pending draft plus a transient
 * "show the chat view" pulse. The Composer drains the draft; the App shell
 * consumes the pulse to switch views.
 */

/** A payload an app hands to the active session. Enrichable: `text` is the body,
 *  `title` becomes a short leading context line, `meta` rides along for the
 *  future (not put into the prompt text today), and `submit` is reserved for a
 *  future auto-send (ignored — the behaviour is always review-in-composer). */
export interface SendToSessionPayload {
  readonly text: string;
  readonly title?: string;
  readonly meta?: Readonly<Record<string, string | number | boolean>>;
  /** Reserved: auto-submit instead of review-in-composer. Ignored today. */
  readonly submit?: boolean;
}

/** What waits to be put in a chat's field, for the person to review and send. */
export interface ComposerDraft {
  readonly text: string;
  readonly attachments: ReadonlyArray<{ readonly path: string; readonly name: string }>;
}

class ComposerDraftStore {
  /** workspaceId -> what waits to be drained into that composer. */
  private drafts = new Map<string, ComposerDraft>();
  /** Transient "bring the chat view forward" request, consumed by the shell. */
  private wantChatView = false;
  private readonly listeners = createListenerSet();

  subscribe = this.listeners.subscribe;

  /** Stage `text` for `workspaceId`'s composer and ask the shell to show chat.
   *  Always emits — even for an identical re-send — because the consumer clears
   *  its snapshot on drain, so the next identical prefill is still observed. */
  prefill(workspaceId: string, text: string): void {
    this.stage(workspaceId, { text, attachments: [] });
    this.wantChatView = true;
    this.listeners.emit();
  }

  /** Stage messages the chat did not take, texts and files, for its composer. */
  giveBack(workspaceId: string, turns: ReadonlyArray<Pick<TurnContent, 'prompt' | 'attachments'>>): void {
    if (turns.length === 0) return;
    this.stage(workspaceId, {
      text: joinTexts(turns.map((turn) => turn.prompt)),
      attachments: turns.flatMap((turn) => turn.attachments ?? []),
    });
    this.listeners.emit();
  }

  /** Behind what already waits, so neither replaces the other. */
  private stage(workspaceId: string, draft: ComposerDraft): void {
    const waiting = this.drafts.get(workspaceId);
    this.drafts.set(
      workspaceId,
      waiting
        ? { text: joinTexts([waiting.text, draft.text]), attachments: [...waiting.attachments, ...draft.attachments] }
        : draft,
    );
  }

  /** Pending draft for a workspace, or null. PURE — safe as a
   *  `useSyncExternalStore` snapshot getter (the same object until it changes). */
  peekDraft(workspaceId: string): ComposerDraft | null {
    return this.drafts.get(workspaceId) ?? null;
  }

  /** Drain a workspace's pending draft (returns it, then clears). Emits so the
   *  snapshot returns to null — idempotent: a second call returns null. */
  takeDraft(workspaceId: string): ComposerDraft | null {
    const draft = this.drafts.get(workspaceId) ?? null;
    if (!draft) return null;
    this.drafts.delete(workspaceId);
    this.listeners.emit();
    return draft;
  }

  /** Drain the pending drafts of every workspace. */
  takeAll(): ReadonlyArray<readonly [workspaceId: string, draft: ComposerDraft]> {
    const all = [...this.drafts];
    if (all.length === 0) return all;
    this.drafts.clear();
    this.listeners.emit();
    return all;
  }

  /** Forget any pending draft for a removed workspace. Called from the
   *  session-removal flow so a draft staged for a session that is deleted
   *  before its composer drains it doesn't linger forever (and can't resurface
   *  if the id is ever reused). No-op when there's nothing staged. */
  dropWorkspace(workspaceId: string): void {
    if (!this.drafts.delete(workspaceId)) return;
    this.listeners.emit();
  }

  /** Whether a "show the chat view" request is pending. PURE snapshot getter. */
  peekChatViewRequest = (): boolean => this.wantChatView;

  /** Clear the "show the chat view" request after the shell has acted on it. */
  consumeChatViewRequest(): void {
    if (!this.wantChatView) return;
    this.wantChatView = false;
    this.listeners.emit();
  }
}

/** Texts one after another, each its own paragraph. */
export function joinTexts(texts: ReadonlyArray<string>): string {
  return texts.map((text) => text.trimEnd()).filter(Boolean).join('\n\n');
}

export const composerDraftStore = new ComposerDraftStore();

/** Fold a payload into the single string the user reviews in the composer.
 *  `title` becomes a leading line; `meta` is intentionally not serialised. */
function formatPayload(payload: SendToSessionPayload): string {
  const text = payload.text;
  const title = payload.title?.trim();
  return title ? `${title}\n\n${text}` : text;
}

/**
 * Hand a payload to the user's ACTIVE session (review-in-composer). Resolves the
 * active workspace from the connection store, prefills its composer, and pulses
 * a chat-view request. Returns `false` (a no-op) when there is no active
 * workspace yet — the caller can surface that, though in practice an app is only
 * reachable once a workspace is connected.
 */
export function sendToSession(payload: SendToSessionPayload): boolean {
  const workspaceId = connectionStore.active$();
  if (!workspaceId) return false;
  composerDraftStore.prefill(workspaceId, formatPayload(payload));
  return true;
}

/** The pending composer prefill for `workspaceId` (null when none). The Composer
 *  subscribes to this and drains it via {@link composerDraftStore.takeDraft}. */
export function usePendingComposerDraft(workspaceId: string | null): ComposerDraft | null {
  return useSyncExternalStore(composerDraftStore.subscribe, () =>
    workspaceId ? composerDraftStore.peekDraft(workspaceId) : null,
  );
}

/**
 * Run `onRequested` once whenever a "show the chat view" pulse arrives (e.g. the
 * user clicked an app's "Send to chat"). The shell wires this to its view-state
 * setter. `onRequested` is held in a ref so an inline callback doesn't re-fire
 * the effect every render.
 */
export function useComposerChatViewRequest(onRequested: () => void): void {
  const cb = useRef(onRequested);
  cb.current = onRequested;
  const requested = useSyncExternalStore(
    composerDraftStore.subscribe,
    composerDraftStore.peekChatViewRequest,
  );
  useEffect(() => {
    if (!requested) return;
    composerDraftStore.consumeChatViewRequest();
    cb.current();
  }, [requested]);
}
