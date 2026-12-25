import type { UserPromptAttachment } from '@moxxy/sdk';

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

export interface RunTurnArgs {
  prompt: string;
  model?: string;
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

/** A message of one chat that is still in the window it was written in. */
export interface UnsentMessage {
  readonly workspaceId: string;
  readonly prompt: string;
  readonly attachments?: ReadonlyArray<PromptAttachment>;
  readonly inlineAttachments?: ReadonlyArray<UserPromptAttachment>;
}

export interface UnsentMessages {
  /** Sent by the person, waiting for their turn, in order. */
  readonly waiting: ReadonlyArray<UnsentMessage>;
  /** In the field of its chat, not sent by the person. */
  readonly written: ReadonlyArray<UnsentMessage>;
}

/** What one window does with chats. Each window has its own queue and its own
 *  chat on screen, so nobody else can tell. */
export interface WindowChats {
  readonly window: 'main' | 'focus';
  /** The chat it shows. */
  readonly shown: string | null;
  /** The chats whose messages wait in it. */
  readonly waiting: ReadonlyArray<string>;
}
