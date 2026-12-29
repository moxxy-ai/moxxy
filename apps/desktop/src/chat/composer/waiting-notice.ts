export interface WaitingState {
  /** Messages wait for the chat itself, not for a turn to end. */
  readonly held: boolean;
  /** What is in the field can only start once the runner is there. */
  readonly needsRunner: boolean;
  readonly ready: boolean;
  /** Not ready because the chat is starting for the first time. */
  readonly warmingUp: boolean;
  /** Whether tools run without asking; null while the chat has not said it. */
  readonly approval: boolean | null;
}

/** Why something has to wait, in a sentence, or null when nothing does. */
export function waitingNotice({ held, needsRunner, ready, warmingUp, approval }: WaitingState): string | null {
  if (needsRunner) return 'Commands and goals can start once Moxxy is ready.';
  if (!held || ready) return null;
  if (!warmingUp) return 'This chat is not connected right now. Your message waits, and will be sent when the chat is back.';
  const starting = 'This chat is still starting. Your message will be sent as soon as it is ready.';
  return approval === null ? `${starting} It is not known yet whether tools will ask you first.` : starting;
}
