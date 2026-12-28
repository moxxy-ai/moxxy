import { useEffect, useState } from 'react';
import type { TurnActivityPhase } from '@moxxy/sdk';

/** How long streamed words may stand still before the chat says what is going on. */
const WORDS_PAUSE_MS = 5_000;

/** Stages that say the agent went on to something other than its words. */
const PAST_WRITING: ReadonlySet<TurnActivityPhase> = new Set([
  'thinking', 'preparing_tool', 'searching', 'waiting_approval', 'reconnecting', 'retrying',
]);

/** Whether the words streaming into the chat stopped coming, though the turn still runs. */
export function useWordsPaused(text: string, phase: TurnActivityPhase | null): boolean {
  const [stillText, setStillText] = useState('');
  useEffect(() => {
    if (!text) return undefined;
    const id = window.setTimeout(() => setStillText(text), WORDS_PAUSE_MS);
    return () => window.clearTimeout(id);
  }, [text]);
  if (!text) return false;
  return text === stillText || (phase !== null && PAST_WRITING.has(phase));
}
