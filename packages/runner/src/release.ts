import type { Session } from '@moxxy/core';
import type { CommandOutput } from '@moxxy/sdk';
import type { RemoteSession } from './remote-session.js';
import type { RunnerServer } from './server.js';

/**
 * How the desktop app ends the process of a chat nobody uses. Only the process
 * knows what still runs in it, so the app asks and the process decides, in one
 * step: when nothing needs it, it takes no more work and ends itself.
 *
 * The question is a command that only `moxxy serve` registers, on a channel no
 * menu lists. A process without it cannot say whether it is in use, and stays.
 */
const COMMAND = 'release-process';
const CHANNEL = 'desktop-host';

/** How long the process may take to get to the question; after that the chat may be open again. */
const ASK_WITHIN_MS = 5_000;
/** How much longer than that its answer may take to arrive. */
const ANSWER_WITHIN_MS = 2_000;

export type ReleaseAnswer =
  /** It stopped taking work and is about to go. */
  | { readonly kind: 'ending' }
  /** Something needs it, or it cannot tell. Nothing changed. */
  | { readonly kind: 'stays'; readonly why: string };

export interface AcceptReleaseOptions {
  /** What only the host of the session knows still needs the process. */
  readonly alsoInUse?: () => ReadonlyArray<string>;
  /** End the process. Called once the answer is on its way. */
  readonly end: () => void;
}

/** Let the desktop app that owns this process ask it to end. */
export function acceptRelease(session: Session, server: RunnerServer, opts: AcceptReleaseOptions): void {
  const decide = (askedUntil: number): CommandOutput => {
    if (!(Date.now() <= askedUntil)) return { kind: 'text', text: 'asked too long ago' };
    const uses = [...session.inUse(), ...server.inUse(), ...(opts.alsoInUse ? opts.alsoInUse() : [])];
    if (uses.length > 0) return { kind: 'text', text: uses.join('; ') };
    // In the same step, so nothing can start between "nothing needs it" and the end.
    session.abort('released');
    setImmediate(opts.end);
    return { kind: 'session-action', action: 'exit' };
  };
  session.commands.register({
    name: COMMAND,
    description: 'Ends the process of a chat nobody uses (asked by the desktop app).',
    channels: [CHANNEL],
    handler: ({ channel, args }) =>
      channel === CHANNEL ? decide(Number(args)) : { kind: 'error', message: `unknown command: /${COMMAND}` },
  });
  server.announce();
}

/** Ask the process behind `session` to end itself. Never rejects: no answer means it stays. */
export async function askToEnd(
  session: RemoteSession,
  withinMs = ASK_WITHIN_MS,
  answerWithinMs = ANSWER_WITHIN_MS,
): Promise<ReleaseAnswer> {
  const command = session.commands.get(COMMAND);
  if (!command) return { kind: 'stays', why: 'its process cannot say whether it is in use' };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const noAnswer = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), Math.max(withinMs, 0) + answerWithinMs);
  });
  try {
    const asked = command.handler({ channel: CHANNEL, sessionId: session.id, args: String(Date.now() + withinMs), session });
    const answer = await Promise.race([Promise.resolve(asked).catch(() => undefined), noAnswer]);
    if (answer?.kind === 'session-action' && answer.action === 'exit') return { kind: 'ending' };
    return { kind: 'stays', why: answer?.kind === 'text' ? answer.text : 'its process did not answer' };
  } finally {
    clearTimeout(timer);
  }
}
