import { MarkdownBody } from '../MarkdownBody';
import type { ReactNode } from 'react';

/** How an answer ends when nothing cut it short: it finished, or it paused to use a tool. */
const COMPLETE: ReadonlySet<string> = new Set(['', 'end_turn', 'tool_use']);

/** What the agent said, as its bubble. The time and the actions that go with
 *  an answer belong to the entry around it. */
export function AssistantBlock({
  text,
  streaming,
  stopReason,
  children,
  chatUpdate,
}: {
  readonly text: string;
  readonly streaming: boolean;
  readonly stopReason?: string;
  readonly children?: ReactNode;
  readonly chatUpdate?: boolean | undefined;
}): JSX.Element {
  const cutShort = stopReason !== undefined && !COMPLETE.has(stopReason);
  return (
    <div className={chatUpdate ? 'bubble bubble--agent chat-talk__update' : 'bubble bubble--agent'} data-testid="block-assistant" data-streaming={streaming}>
      {children}
      <MarkdownBody text={text} streaming={streaming} />
      {cutShort && <p className="bubble__note">Stopped: {stopReason.replace(/_/g, ' ')}</p>}
    </div>
  );
}
