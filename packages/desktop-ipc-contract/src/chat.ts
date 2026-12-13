import type { ChatContext, MentionedChat, UserPromptAttachment } from '@moxxy/sdk';

// ---------- Chat -----------------------------------------------------------

export interface PromptAttachment {
  /** Local-file path the agent should be able to read. Absolute when
   *  picked from the workspace file tree, native-picker path when
   *  picked via Attach. */
  readonly path: string;
  /** Display name (basename of `path`). */
  readonly name: string;
}

/** Whether a runner turn belongs to the visible conversation or is an
 * implementation task owned by a transient surface such as Settings. */
export type RunTurnVisibility = 'foreground' | 'background';

/** A message waiting in a chat's queue (in the host) while the chat works. */
export interface QueuedTurn {
  readonly workId?: string;
  readonly id: string;
  readonly prompt: string;
  readonly attachments?: ReadonlyArray<PromptAttachment>;
  readonly inlineAttachments?: ReadonlyArray<UserPromptAttachment>;
  /** Set when another chat of the workspace wrote it (a message, or the answer to one). */
  readonly from?: QueuedTurnSender;
}

/** The chat a waiting message came from. */
export interface QueuedTurnSender {
  readonly chatId: string;
  readonly chatName: string;
  readonly messageId: string;
  readonly role: 'request' | 'reply';
}

/** What `session.enqueueTurn` did: started the turn at once, or queued it. */
export type EnqueueTurnResult = { readonly turnId: string } | { readonly queuedId: string };

export interface ContextCandidate {
  readonly id: string;
  readonly turnId: string;
  readonly who: 'person' | 'agent';
  readonly text: string;
}

export interface RunTurnArgs {
  prompt: string;
  model?: string;
  /** Chats of the workspace the person pointed to (`#name`, or joined to the message). */
  chats?: ReadonlyArray<MentionedChat>;
  /** Parts of other chats the person took into the message, quoted with the chat each came from. */
  contexts?: ReadonlyArray<ChatContext>;
  /** Defaults to `foreground`. Background turns never drive chat/Focus busy UI. */
  visibility?: RunTurnVisibility;
  attachments?: ReadonlyArray<PromptAttachment>;
  /**
   * Inline attachments for clients that cannot reference host filesystem
   * paths: the payload itself crosses the wire
   * (base64 bytes for image/document/audio, inline text for file/stdin) in
   * the SDK's `UserPromptAttachment` shape, and the host forwards it to
   * `session.runTurn`'s `attachments` option untouched. Path-based
   * `attachments` stay the desktop's local-renderer path.
   */
  inlineAttachments?: ReadonlyArray<UserPromptAttachment>;
}

export interface RunTurnResult {
  turnId: string;
}

/** Authoritative live foreground-turn snapshot from the current driver.
 * Persisted history is deliberately not consulted for this value. */
export interface ActiveTurnSnapshot {
  turnId: string | null;
}
