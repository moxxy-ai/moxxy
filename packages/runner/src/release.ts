import type { Session } from '@moxxy/core';
import type { CommandOutput } from '@moxxy/sdk';
import type { RemoteSession } from './remote-session.js';
import type { RunnerServer } from './server.js';

/**
 * How the desktop app ends the process of a chat, over the connection it has to
 * it, so that the process ends with everything it started: Windows has no signal
 * for that, every signal ends a process there at once.
 *
 * The process of a chat nobody uses is asked. Only the process knows what still
 * runs in it, so it decides, in one step: when nothing needs it, it takes no
 * more work and ends itself. A process that has to go (the app quits, the chat
 * is removed or starts anew) is told.
 *
 * Both are commands that only `moxxy serve` registers, on a channel no menu
 * lists. A process without them cannot say whether it is in use, and stays;
 * one that cannot be told is ended from outside.
 */
const ASK = 'release-process';
const TELL = 'end-process';
const CHANNEL = 'desktop-host';

/** How long the process may take to get to the question; after that the chat may be open again. */
const ASK_WITHIN_MS = 5_000;
/** How much longer than that its answer may take to arrive. */
const ANSWER_WITHIN_MS = 2_000;
/** How long a process that is told to end may take to say that it does. Short: the app may be quitting. */
const TOLD_WITHIN_MS = 500;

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
  const endNow = (why: string): CommandOutput => {
    session.abort(why);
    setImmediate(opts.end);
    return { kind: 'session-action', action: 'exit' };
  };
  const decide = (askedUntil: number): CommandOutput => {
    if (!(Date.now() <= askedUntil)) return { kind: 'text', text: 'asked too long ago' };
    const uses = [...session.inUse(), ...server.inUse(), ...(opts.alsoInUse ? opts.alsoInUse() : [])];
    if (uses.length > 0) return { kind: 'text', text: uses.join('; ') };
    // In the same step, so nothing can start between "nothing needs it" and the end.
    return endNow('released');
  };
  const register = (name: string, description: string, handle: (args: string) => CommandOutput): void =>
    session.commands.register({
      name,
      description,
      channels: [CHANNEL],
      handler: ({ channel, args }) => (channel === CHANNEL ? handle(args) : { kind: 'error', message: `unknown command: /${name}` }),
    });
  register(ASK, 'Ends the process of a chat nobody uses (asked by the desktop app).', (args) => decide(Number(args)));
  register(TELL, 'Ends the process of a chat (told by the desktop app).', () => endNow('ended by the desktop app'));
  server.announce();
}

/** Ask the process behind `session` to end itself. Never rejects: no answer means it stays. */
export async function askToEnd(
  session: RemoteSession,
  withinMs = ASK_WITHIN_MS,
  answerWithinMs = ANSWER_WITHIN_MS,
): Promise<ReleaseAnswer> {
  if (!session.commands.get(ASK)) return { kind: 'stays', why: 'its process cannot say whether it is in use' };
  const answer = await send(session, ASK, String(Date.now() + withinMs), Math.max(withinMs, 0) + answerWithinMs);
  if (ends(answer)) return { kind: 'ending' };
  return { kind: 'stays', why: answer?.kind === 'text' ? answer.text : 'its process did not answer' };
}

/**
 * Tell the process behind `session` to end itself, whatever still runs in it.
 * Never rejects: false means that it did not hear it and has to be ended.
 */
export async function tellToEnd(session: RemoteSession, withinMs = TOLD_WITHIN_MS): Promise<boolean> {
  return ends(await send(session, TELL, '', withinMs));
}

const ends = (answer: CommandOutput | undefined): boolean => answer?.kind === 'session-action' && answer.action === 'exit';

/** What the process answers to one of the commands above; undefined when it has none, fails or takes too long. */
async function send(session: RemoteSession, name: string, args: string, withinMs: number): Promise<CommandOutput | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const noAnswer = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), withinMs);
  });
  try {
    const sent = session.commands.get(name)?.handler({ channel: CHANNEL, sessionId: session.id, args, session });
    return (await Promise.race([sent, noAnswer])) ?? undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}
