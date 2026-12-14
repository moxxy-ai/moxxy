import { chatMessageOfCall, sharedWorkOfCall, type Block as FoldedBlock } from '@moxxy/chat-model';
import { SkillGroupView } from '../SkillGroupView';
import { EventBlockView, stamp } from './EventBlockView';
import { pausedMessage } from '../chat-talk/chat-limit';
import { PausedExchange } from '../chat-talk/PausedExchange';
import { OutgoingChatMessage } from '../chat-talk/ChatMessages';
import { SharedWorkBlock } from '../shared-work/SharedWorkBlock';
import { ToolBlock } from './ToolBlock';
import { SubagentView } from './SubagentView';
import { SubagentGroupView } from './SubagentGroupView';
import { StepListView } from './StepList';
import type { ImagePreviewItem } from '../image-preview/types';
import { LiveToolGroupView } from '../ToolGroupView';
import { TraceEntry } from '../trace/TraceEntry';

/**
 * One transcript block, rendered from the shared @moxxy/chat-model fold.
 *
 *   - event(user_prompt)       the person's bubble (or a trigger note).
 *   - event(assistant_message) the agent's bubble.
 *   - event(reasoning)         folded, quiet.
 *   - event(error/abort)       a note.
 *   - tool-call                one quiet row; a message sent to another chat
 *                              is an outgoing message instead.
 *   - skill-scope              SkillGroupView (banner + nested children).
 *   - subagent / -group        an agent row, or a foldable tree of siblings.
 *   - live-tools               each in-flight call as a row.
 *   - step-list                the agent's own list of steps for the turn.
 *
 * The in-flight streaming assistant text is NOT a block: Transcript renders it
 * via {@link StreamingAssistant} at the tail.
 */
export function BlockView({
  block,
  onPreviewImage,
}: {
  readonly block: FoldedBlock;
  readonly onPreviewImage?: (image: ImagePreviewItem) => void;
}): JSX.Element | null {
  switch (block.kind) {
    case 'event':
      return <EventBlockView event={block.event} onPreviewImage={onPreviewImage} />;
    case 'tool-call': {
      const work = sharedWorkOfCall(block);
      if (work) {
        return (
          <TraceEntry kind="chat-out" meta={stamp(block.request.ts)}>
            <SharedWorkBlock display={work} />
          </TraceEntry>
        );
      }
      const paused = pausedMessage(block);
      if (paused) return <TraceEntry kind="chat-out"><PausedExchange message={paused} /></TraceEntry>;
      const sent = chatMessageOfCall(block);
      if (sent) {
        return (
          <TraceEntry kind="chat-out">
            <OutgoingChatMessage message={sent} time={stamp(block.request.ts)} />
          </TraceEntry>
        );
      }
      return (
        <TraceEntry kind="tool">
          <ToolBlock
            name={block.request.name}
            input={block.request.input}
            outcome={block.outcome}
          />
        </TraceEntry>
      );
    }
    case 'skill-scope':
      return (
        <TraceEntry kind="tool">
          <SkillGroupView scope={block} />
        </TraceEntry>
      );
    // These three draw their own entry, so they are not wrapped in a second one.
    case 'subagent':
      return <SubagentView block={block} />;
    case 'subagent-group':
      return <SubagentGroupView block={block} />;
    case 'live-tools':
      return (
        <TraceEntry kind="tool">
          <LiveToolGroupView block={block} />
        </TraceEntry>
      );
    case 'step-list':
      return (
        <TraceEntry kind="tool">
          <StepListView block={block} />
        </TraceEntry>
      );
    default: {
      // Exhaustiveness guard: a new Block kind in @moxxy/chat-model must be
      // handled here or this becomes a compile error rather than rendering blank.
      const _exhaustive: never = block;
      return null;
    }
  }
}
