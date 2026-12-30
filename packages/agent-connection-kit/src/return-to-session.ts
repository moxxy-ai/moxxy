import { SESSION_QUESTION_ID, waitFor, type QuestionItem, type QuestionOutcome } from '@moxxy/sdk';

/** What a failed attempt to open a saved session shows. */
export type SessionVerdict = 'missing' | 'unusable' | 'other-folder' | 'unclear';

/** Why the agent works in a new session although the conversation already has turns. */
export type NewSessionBecause = 'missing' | 'unusable' | 'other-folder' | 'chosen' | 'joining';

/** How long to wait before each further attempt. */
const PAUSES_MS = [500, 2000, 5000];

const LONGEST_DETAIL = 300;
/** Room for the path of a saved session and the reason that stands behind it. */
const LONGEST_QUOTE_IN_QUESTION = 200;
const NO_REASON = 'no reason was given';

/** One field of a value of unknown shape; `undefined` when it has none or it cannot be read. */
export function fieldOf(value: unknown, name: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  try {
    return Reflect.get(value, name);
  } catch {
    return undefined;
  }
}

/** The agent did not open the session and nothing proves that it is gone. */
export class SessionUnclearError extends Error {
  override readonly name = 'SessionUnclearError';
  readonly agent: string;
  /** The agent's own words, shortened to their end when they are long. */
  readonly detail: string;

  constructor(agent: string, cause: unknown) {
    const detail = wordsOf(cause);
    super(
      `${agent} could not open its saved session for this conversation: ${quoted(detail)}. ` +
        'The session was kept and nothing was started in its place. ' +
        `${agent} will try to open the same session again when you write your next message.`,
      { cause },
    );
    this.agent = agent;
    this.detail = detail;
  }
}

function wordsOf(cause: unknown): string {
  const message = typeof cause === 'string' ? cause : fieldOf(cause, 'message');
  const words = typeof message === 'string' ? message.replace(/\s+/g, ' ').trim() : '';
  return words === '' ? NO_REASON : endOf(words, LONGEST_DETAIL);
}

function quoted(detail: string): string {
  return detail === NO_REASON ? detail : `“${detail}”`;
}

/** The last whole words of a text, or the last whole characters when one word alone is too long. */
function endOf(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const lastLeftOut = text.length - limit - 1;
  const wordStart = text.indexOf(' ', lastLeftOut) + 1;
  return `… ${text.slice(wordStart > 0 ? wordStart : endOfCharacterAt(text, lastLeftOut))}`;
}

/** Where the character at this position ends, as a person sees characters: a flag or a family is one. */
function endOfCharacterAt(text: string, position: number): number {
  const character = new Intl.Segmenter().segment(text).containing(position);
  return character === undefined ? text.length : character.index + character.segment.length;
}

/**
 * Opens the saved session, patiently: what is unclear now can work a moment later.
 * An attempt that already runs is never left alone, because only its result can be closed.
 */
export async function returnToSession<T>(opts: {
  readonly signal: AbortSignal;
  readonly start: () => Promise<T>;
}): Promise<T> {
  const { signal, start } = opts;
  for (let failures = 0; ; failures += 1) {
    signal.throwIfAborted();
    try {
      return await start();
    } catch (error) {
      signal.throwIfAborted();
      const pauseMs = PAUSES_MS[failures];
      if (!(error instanceof SessionUnclearError) || pauseMs === undefined) throw error;
      await waitFor(() => undefined, { wakeOn: [], timeoutMs: pauseMs, signal });
    }
  }
}

/** What the agent is told in front of the person's next message in its new session. */
export function newSessionNote(because: NewSessionBecause, record: string | undefined): string | undefined {
  if (record === undefined || record.trim() === '') return undefined;
  return `${because === 'joining' ? JOINING_NOTE : REPLACED_NOTE}\n\n${record}`;
}

const REPLACED_NOTE =
  'Your earlier session for this conversation is not in use any more, so this one is new. ' +
  'The record below is what you have of the conversation. ' +
  'Carry on from there; you need not mention the change.';

/** Also used when the agent's own first turns ended before it answered, so it must not speak of another agent. */
const JOINING_NOTE =
  'This conversation already has a beginning, but you have no earlier session for it. ' +
  'The record below is what you have of the conversation. ' +
  'Carry on from there.';

/** The sentence the person sees in the chat when the agent goes on in a new session. */
export function newSessionNotice(agent: string, because: NewSessionBecause): string | undefined {
  if (because === 'joining') return undefined;
  return `${agent} goes on in a new session${REASONS[because]}, and it was given the conversation so far.`;
}

const REASONS: Readonly<Record<Exclude<NewSessionBecause, 'joining'>, string>> = {
  missing: ' because its earlier one no longer exists',
  unusable: ' because its earlier one can no longer be used',
  'other-folder': ' because its earlier one belongs to another folder',
  chosen: '',
};

const TRY_AGAIN = 'try-again';
const NEW_SESSION = 'new-session';

/** Lets the person decide when the session stays unclear. */
export function sessionQuestion(error: SessionUnclearError): QuestionItem {
  const { agent, detail } = error;
  return {
    id: SESSION_QUESTION_ID,
    header: 'Session',
    question:
      `${agent} cannot open its session for this conversation right now: ` +
      `${quoted(endOf(detail, LONGEST_QUOTE_IN_QUESTION))}. What would you like to do?`,
    options: [
      {
        id: TRY_AGAIN,
        label: 'Try again',
        description: `${agent} tries once more to open the same session, with everything in it.`,
      },
      {
        id: NEW_SESSION,
        label: 'Start a new session with this conversation',
        description:
          `${agent} reads the record of this conversation, ` +
          'but anything it found out along the way and did not mention is lost.',
      },
    ],
    multiSelect: false,
    allowOther: false,
  };
}

/** What the person chose; `none` unless it is clearly one of the two. */
export function sessionAnswer(outcome: QuestionOutcome): 'try-again' | 'new-session' | 'none' {
  if (outcome.kind !== 'answered') return 'none';
  const answer = outcome.answers[SESSION_QUESTION_ID];
  if (answer === undefined || answer.selected.length !== 1 || answer.other?.trim()) return 'none';
  const [choice] = answer.selected;
  return choice === TRY_AGAIN || choice === NEW_SESSION ? choice : 'none';
}
