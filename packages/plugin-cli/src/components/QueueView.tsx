import React from 'react';
import { Box, Text } from 'ink';
import { Glyphs } from '../theme.js';
import type { QueuedMessage } from '../session/use-turn-runner.js';

/**
 * Single dim line rendered directly above the input box. A thin top
 * rule separates it from the chat above so the strip reads as input
 * chrome rather than message content.
 *
 *   ──────────────────────────────────────────────────────────────────
 *   ↑ next: triage the failed CI run · +2 more · ↑ edit · ⌃t send · ⌃b drop
 *
 * While a message is edited in the input box, the strip says which one and how
 * the edit ends. Users can review the full backlog via the `/queue` slash command.
 */

const PREVIEW_MAX = 60;

function oneLinePreview(s: string): string {
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length <= PREVIEW_MAX ? flat : flat.slice(0, PREVIEW_MAX) + '…';
}

/** What the strip says: the part that gives way on a narrow terminal, and the part that stays. */
function stripText({ messages, priority, editing }: QueueViewProps): { about: string; keys: string } | null {
  const waiting = priority ? [priority, ...messages] : messages;
  const [first] = waiting;
  if (!first) return null;
  if (editing) {
    const several = waiting.length > 1;
    return {
      about: several ? `editing ${waiting.indexOf(editing) + 1} of ${waiting.length}` : 'editing the queued message',
      keys: ` · Enter save · Esc cancel${several ? ' · ↑ next message' : ''}`,
    };
  }
  return {
    about: `${priority ? 'next' : 'queued'}: ${oneLinePreview(first.text)}`,
    keys: `${waiting.length > 1 ? ` · +${waiting.length - 1} more` : ''} · ↑ edit · ⌃t send · ⌃b drop`,
  };
}

export interface QueueViewProps {
  readonly messages: ReadonlyArray<QueuedMessage>;
  readonly priority: QueuedMessage | null;
  /** The one of them that is open in the input box. */
  readonly editing: QueuedMessage | null;
}

export const QueueView: React.FC<QueueViewProps> = (props) => {
  const text = stripText(props);
  if (!text) return null;

  return (
    <Box
      flexDirection="column"
      borderStyle="single"
      borderBottom={false}
      borderLeft={false}
      borderRight={false}
      borderColor="blackBright"
      borderDimColor
    >
      <Box>
        <Box flexShrink={0}>
          <Text color="blackBright" dimColor>{Glyphs.contextUp} </Text>
        </Box>
        <Text dimColor wrap="truncate-end">{text.about}</Text>
        <Box flexShrink={0}>
          <Text dimColor>{text.keys}</Text>
        </Box>
      </Box>
    </Box>
  );
};
