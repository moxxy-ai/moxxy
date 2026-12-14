import type { AssistantMessageEvent, MoxxyEvent } from '@moxxy/sdk';
import { accountLimitOfEvent } from '@moxxy/sdk/agent-account-limit';
import { AGENT_NO_REPLY_TEXT, isAgentNoReplyEvent } from '@moxxy/sdk/agent-no-reply';
import { accountLimitText, questionClosedText } from '@moxxy/chat-model';
import { UserBlock } from './UserBlock';
import { TriggerBlock } from './TriggerBlock';
import { ActionRow } from './ActionRow';
import { AssistantBlock } from './AssistantBlock';
import { ReasoningBlock } from './ReasoningBlock';
import type { ImagePreviewItem } from '../image-preview/types';
import { TraceEntry } from '../trace/TraceEntry';
import { ModeNoteLine } from '../modes/ModeNoteLine';
import { ModeOutcomeCard } from '../modes/ModeOutcomeCard';
import { useModeNote, useModeOutcome } from '../modes/ModeTranscriptContext';
import { usePlanCard } from '../modes/plan-next';
import { IncomingChatMessage } from '../chat-talk/ChatMessages';
import { useChatAnswer } from '../chat-talk/useChatAnswer';
import { ReplyPreview } from '../chat-talk/ReplyPreview';

export function AssistantMessageEntry({ text, event, commentary = false, streaming = false }: {
  readonly text: string;
  readonly event?: AssistantMessageEvent;
  readonly commentary?: boolean;
  readonly streaming?: boolean;
}): JSX.Element {
  const back = useChatAnswer(event && !commentary && event.stopReason === 'end_turn' ? event.turnId : undefined);
  return (
    <TraceEntry kind={commentary || back?.update ? 'commentary' : 'agent'}
      meta={event ? stamp(event.ts) : streaming && !commentary ? '' : undefined}
      actions={event && <ActionRow text={text} />}>
      <AssistantBlock text={text} streaming={streaming} stopReason={event?.stopReason} chatUpdate={back?.update}>
        {back?.preview && <ReplyPreview preview={back.preview} />}
      </AssistantBlock>
      {back?.destination && (
        <span className="chat-talk__back" data-testid="chat-reply-back">
          Sent back to #{back.destination.chatName}
        </span>
      )}
    </TraceEntry>
  );
}

export function EventBlockView({
  event,
  onPreviewImage,
}: {
  readonly event: MoxxyEvent;
  readonly onPreviewImage?: (image: ImagePreviewItem) => void;
}): JSX.Element | null {
  // Both are undefined outside a plan, goal or research turn.
  const outcome = useModeOutcome(event.id);
  const note = useModeNote(event.id);
  const plan = usePlanCard(event.id, outcome);
  switch (event.type) {
    case 'user_prompt':
      // Another chat of the workspace wrote, or answered: a message, not a trigger.
      if (event.origin?.kind === 'chat') {
        return (
          <TraceEntry kind="chat-in">
            <IncomingChatMessage event={event} time={stamp(event.ts)} />
          </TraceEntry>
        );
      }
      // A machine-initiated turn (fired webhook/schedule/workflow) renders as a
      // compact, expandable trigger marker instead of the raw synthesized prompt.
      return event.origin ? (
        <TraceEntry kind="trigger">
          <TriggerBlock origin={event.origin} text={event.text} eventId={String(event.id)} />
        </TraceEntry>
      ) : (
        <TraceEntry kind="commanded" meta={stamp(event.ts)}>
          <UserBlock
            text={event.text}
            chats={event.chats}
            contexts={event.contexts}
            seq={event.seq}
            attachments={event.attachments}
            onPreviewImage={onPreviewImage}
          />
        </TraceEntry>
      );
    case 'assistant_message':
      return plan.outcome ? (
        <TraceEntry kind="agent" meta={stamp(event.ts)} actions={<ActionRow text={event.content} />}>
          <ModeOutcomeCard outcome={plan.outcome} text={event.content} actions={plan.actions} rewrite={plan.rewrite} />
        </TraceEntry>
      ) : <AssistantMessageEntry text={event.content} event={event} commentary={event.stopReason === 'tool_use'} />;
    case 'reasoning_message':
      return (
        <TraceEntry kind="reasoning">
          <ReasoningBlock event={event} />
        </TraceEntry>
      );
    case 'error':
      return (
        <TraceEntry kind="error" label="Error" meta={stamp(event.ts)}>
          <SystemBlock text={event.message} tone="error" />
        </TraceEntry>
      );
    case 'abort':
      return (
        <TraceEntry kind="system" label="Stopped" meta={stamp(event.ts)}>
          <SystemBlock text={event.reason} tone="info" />
        </TraceEntry>
      );
    case 'plugin_event': {
      const closed = questionClosedText(event);
      if (closed) {
        return (
          <TraceEntry kind="system">
            <SystemBlock text={closed} tone="info" />
          </TraceEntry>
        );
      }
      // An agent's used-up account limit is said where the turn stopped, in place of its raw error.
      const limit = accountLimitOfEvent(event);
      if (limit && limit.limit.state === 'reached') {
        return (
          <TraceEntry kind="error" label="Limit" meta={stamp(event.ts)}>
            <SystemBlock text={accountLimitText(limit, event.ts ?? Date.now())} tone="error" />
          </TraceEntry>
        );
      }
      if (isAgentNoReplyEvent(event)) {
        return (
          <TraceEntry kind="system">
            <SystemBlock text={AGENT_NO_REPLY_TEXT} tone="info" />
          </TraceEntry>
        );
      }
      // A step of a plan, goal or research run; any other plugin event is
      // bookkeeping.
      return note ? (
        <TraceEntry kind="system">
          <ModeNoteLine note={note} />
        </TraceEntry>
      ) : null;
    }
    default:
      // skill_invoked is consumed into skill-scope; everything else is
      // bookkeeping the chat surface doesn't render.
      return null;
  }
}

/** When the entry happened, to the minute: a message is not a log line. */
export function stamp(ts: number | undefined): string | undefined {
  if (ts === undefined) return undefined;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
}

function SystemBlock({
  text,
  tone,
}: {
  readonly text: string;
  readonly tone: 'info' | 'error';
}): JSX.Element {
  return (
    <div
      className="note"
      data-testid="block-system"
      data-tone={tone}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      {text}
    </div>
  );
}
