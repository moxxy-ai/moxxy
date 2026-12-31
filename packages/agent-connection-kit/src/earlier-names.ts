/** Names that add-ons made for the previous release still import. They go away with the next release. */
import { newSessionNote, SessionUnclearError } from './return-to-session.js';

/** @deprecated Use the result of `returnToSession`, and a `SessionVerdict` for a session that is gone. */
export type Resumed<T> = { readonly kind: 'loaded'; readonly session: T } | { readonly kind: 'gone' };

/** @deprecated Use the options of `returnToSession`. */
export interface ResumeOptions<T> {
  readonly label: string;
  readonly load: () => Promise<T>;
  readonly gone: (error: unknown) => boolean | Promise<boolean>;
  readonly retryAfterMs?: number;
}

/** @deprecated Use `NewSessionBecause`: `missing` for `lost`, `joining` for `new`. */
export type NewSessionReason = 'lost' | 'new';

/** @deprecated Use `newSessionNote` with the record of the conversation. */
export const LOST_SESSION_NOTE: string =
  'Your earlier session for this conversation is gone, and you start without that history. ' +
  'Tell the person so in one sentence before anything else.';

/** @deprecated Use `newSessionNote`. */
export function earlierConversationNote(reason: NewSessionReason, earlier: string | undefined): string | undefined {
  if (reason === 'new') return newSessionNote('joining', earlier);
  return newSessionNote('missing', earlier) ?? LOST_SESSION_NOTE;
}

/** @deprecated Use `returnToSession`, which can be stopped and tries for longer. */
export async function resumeAgentSession<T>(opts: ResumeOptions<T>): Promise<Resumed<T>> {
  const first = await attempt(opts);
  if (first.kind !== 'unclear') return first;
  await new Promise((resolve) => setTimeout(resolve, opts.retryAfterMs ?? 500));
  const second = await attempt(opts);
  if (second.kind !== 'unclear') return second;
  throw new SessionUnclearError(opts.label, second.error);
}

type Attempt<T> = Resumed<T> | { readonly kind: 'unclear'; readonly error: unknown };

async function attempt<T>({ load, gone }: ResumeOptions<T>): Promise<Attempt<T>> {
  try {
    return { kind: 'loaded', session: await load() };
  } catch (error) {
    return (await isGone(gone, error)) ? { kind: 'gone' } : { kind: 'unclear', error };
  }
}

/** A check that fails itself proves nothing. */
async function isGone(gone: ResumeOptions<unknown>['gone'], error: unknown): Promise<boolean> {
  try {
    return await gone(error);
  } catch {
    return false;
  }
}
