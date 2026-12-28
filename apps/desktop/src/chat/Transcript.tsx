import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { TranscriptViewport } from './TranscriptViewport';
import type { TranscriptNavigation } from './useTranscriptViewport';
import type { MoxxyEvent } from '@moxxy/sdk';
import {
  blocksEquivalent,
  IncrementalFold,
  type Block as FoldedBlock,
  type CompactToolMap,
} from '@moxxy/chat-model';
import { buildRenderNodes, keyOfNode, onShowInChat, type Extension, type LiveTurnActivity, type RenderNode } from '@moxxy/client-core';
import type { ConnectionPhase } from '@moxxy/desktop-ipc-contract';
import { AgentWorkLinkProvider } from './agent-work-link';
import { BlockView } from './BlockView';
import { AssistantMessageEntry } from './blocks/EventBlockView';
import { AttachmentReaderProvider } from './attachments/AttachmentReaderContext';
import { PictureReaderProvider } from './markdown/PictureReaderContext';
import { ToolIconProvider } from './ToolIconContext';
import { ImagePreviewProvider } from './image-preview/ImagePreviewContext';
import { ToolGroupView } from './ToolGroupView';
import { ExtensionCard } from './ExtensionCard';
import { StreamingReasoning } from './blocks/StreamingReasoning';
import { ThinkingGroupView } from './blocks/ReasoningBlock';
import { TraceEntry } from './trace/TraceEntry';
import { JumpToLatest, useNewContentBelow } from './JumpToLatest';
import { HistoryLoadStatus } from './HistoryLoadStatus';
import { containsToolAnchor, useTranscriptKeys } from './useTranscriptKeys';
import { useStickToLatest } from './useStickToLatest';
import { useWordsPaused } from './useWordsPaused';
import type { ImagePreviewItem } from './image-preview/types';
import { transcriptNodes } from './transcript-nodes';
import { WorkGroupView } from './WorkGroupView';
import { ImageStrip } from './blocks/ToolImages';
import { ResultImagesShown, useResultImages } from './result-images/useResultImages';
import { ModeTranscriptContext } from './modes/ModeTranscriptContext';
import { PlanNextContext, type AnswerPlan } from './modes/plan-next';
import { readModeEvents } from './modes/mode-events';

interface TranscriptProps {
  readonly events: ReadonlyArray<MoxxyEvent>;
  readonly extensions: ReadonlyArray<Extension>;
  readonly streamingText: string;
  readonly streamingCommentary?: boolean;
  /** Live thinking text for the active turn (reasoning models); shown as a
   *  dim preview before the answer text starts arriving. */
  readonly streamingReasoning?: string;
  /** Ephemeral live progress and heartbeat timestamps for the active turn. */
  readonly liveActivity?: LiveTurnActivity | null;
  /** True while the run is parked on a permission prompt or open Question. */
  readonly waitingForApproval?: boolean;
  /** Runner connection phase for distinguishing disconnects from model waits. */
  readonly connectionPhase?: ConnectionPhase['phase'];
  readonly sending?: boolean;
  /** Forwarded into ExtensionCard for the dismiss control. */
  readonly workspaceId?: string;
  /** True when older history can be paged in by scrolling to the top. */
  readonly hasOlder?: boolean;
  readonly oldestCursor?: number | null;
  readonly loadingOlder?: boolean;
  /** Fired when the user scrolls to the top edge — load the older page. */
  readonly onReachedTop?: () => void;
  readonly onPreviewImage?: (image: ImagePreviewItem) => void;
  /** Presentation metadata advertised by the live tool registry. */
  readonly compactTools?: CompactToolMap;
  /** Carries the open plan out; null or absent where that is not on offer. */
  readonly onPlanNext?: AnswerPlan | null;
}

/** Memoised per-block so a streaming chunk (which only changes
 *  `streamingText`) doesn't repaint settled rows. */
const MemoBlock = memo(
  function MemoBlock({
    block,
    onPreviewImage,
    foldVersion: _foldVersion,
  }: {
    readonly block: FoldedBlock;
    readonly onPreviewImage?: (image: ImagePreviewItem) => void;
    /** Mutable incremental-fold blocks need a scalar revision so memo sees
     *  outcome/scope changes even when the object reference is stable. */
    readonly foldVersion: number;
  }): JSX.Element | null {
    return <BlockView block={block} onPreviewImage={onPreviewImage} />;
  },
  (a, b) =>
    a.foldVersion === b.foldVersion &&
    blocksEquivalent(a.block, b.block) &&
    a.onPreviewImage === b.onPreviewImage,
);

const keyOf = keyOfNode;

interface RowProps {
  readonly liveText?: string;
  readonly writing?: boolean;
  readonly wordsPaused?: boolean;
  readonly streamingReasoning?: string;
  readonly liveActivity?: LiveTurnActivity | null;
  readonly waitingForApproval?: boolean;
  readonly connectionPhase?: ConnectionPhase['phase'];
  readonly node: RenderNode;
  readonly workspaceId?: string;
  readonly onPreviewImage?: (image: ImagePreviewItem) => void;
  readonly foldVersion: number;
}

function Row(props: RowProps): JSX.Element {
  // Pictures a turn made stay in sight while its work is folded away.
  const images = useResultImages(props.node, props.foldVersion);
  return (
    <div className="transcript__row">
      <ResultImagesShown.Provider value={images !== null}>
        <NodeView {...props} />
      </ResultImagesShown.Provider>
      {images && <ImageStrip images={images} />}
    </div>
  );
}

function NodeView({ node, workspaceId, onPreviewImage, foldVersion, streamingReasoning, liveText, writing, wordsPaused, liveActivity, waitingForApproval, connectionPhase }: RowProps): JSX.Element {
  const renderStep = (step: RenderNode) => (
    <NodeView node={step} workspaceId={workspaceId} onPreviewImage={onPreviewImage} foldVersion={foldVersion} />
  );
  return (
    <>
      {node.kind === 'ext' ? (
        <ExtensionCard ext={node.ext} workspaceId={workspaceId} />
      ) : node.kind === 'work' ? (
        <WorkGroupView
          group={node}
          liveText={liveText}
          writing={writing}
          wordsPaused={wordsPaused}
          streamingReasoning={streamingReasoning}
          liveActivity={liveActivity}
          waitingForApproval={waitingForApproval}
          connectionPhase={connectionPhase}
          compact={node.compactStep && renderStep(node.compactStep)}
        >
          {(visibleComment) => node.nodes.map((inner) => inner.kind === 'block' && inner.block.kind === 'event' && inner.block.event === visibleComment ? null : (
            <div key={keyOf(inner)} className="work-group__step">
              {renderStep(inner)}
            </div>
          ))}
        </WorkGroupView>
      ) : node.kind === 'tool-group' ? (
        <ToolGroupView tools={node.tools} />
      ) : node.kind === 'thinking' ? (
        <TraceEntry kind="reasoning">
          <ThinkingGroupView events={node.events} />
        </TraceEntry>
      ) : (
        <MemoBlock
          block={node.block}
          onPreviewImage={onPreviewImage}
          foldVersion={foldVersion}
        />
      )}
    </>
  );
}

export function Transcript({
  events,
  extensions,
  streamingText,
  streamingCommentary = false,
  streamingReasoning = '',
  liveActivity = null,
  waitingForApproval = false,
  connectionPhase,
  sending,
  workspaceId,
  hasOlder,
  oldestCursor,
  loadingOlder = false,
  onReachedTop,
  onPreviewImage,
  compactTools,
  onPlanNext = null,
}: TranscriptProps): JSX.Element {
  // Fold only when committed events / extensions change — never on a
  // streaming tick (the events array reference is stable across chunks). The
  // IncrementalFold re-folds only the unsettled tail past its high-water mark
  // instead of re-walking the whole event log on every committed event (the
  // old O(n²)/turn behaviour); buildRenderNodes only consults it on the common
  // no-extension fast path, and the result stays byte-identical. The optional
  // chaining degrades gracefully to the (identical) un-cached slow path when
  // IncrementalFold is unavailable.
  const foldRef = useRef<IncrementalFold | null>(null);
  const compactRef = useRef<CompactToolMap | undefined>(undefined);
  if (
    typeof IncrementalFold === 'function' &&
    (foldRef.current === null || compactRef.current !== compactTools)
  ) {
    foldRef.current = new IncrementalFold(compactTools);
    compactRef.current = compactTools;
  }
  // What the plan, goal and research modes reported about these turns.
  const modes = useMemo(() => readModeEvents(events), [events]);
  // The active work row receives steps in place; the final answer stays separate.
  const running = sending === true;
  const nodes = useMemo(
    () => transcriptNodes(
      buildRenderNodes(events, extensions, foldRef.current ?? undefined, compactTools),
      modes,
      running,
      hasOlder,
    ),
    [events, extensions, compactTools, modes, running, hasOlder],
  );
  const foldVersion = foldRef.current?.version ?? events.length;

  const navigationRef = useRef<TranscriptNavigation>(null);

  // The initial viewport opens on the last message.
  const [atBottom, setAtBottom] = useState(true);
  const [atTop, setAtTop] = useState(false);

  // Changes on APPENDS only (new last row or streaming chunk) — stable
  // across upward-pagination prepends, so paging in history never fakes an
  // unread hint or flickers the jump button.
  const lastNode = nodes.length > 0 ? nodes[nodes.length - 1] : undefined;
  const liveWork = lastNode?.kind === 'work' && lastNode.active ? lastNode : undefined;
  const lastKey = lastNode ? keyOf(lastNode) : '';
  const newBelow = useNewContentBelow(atBottom, `${lastKey}:${liveWork?.steps ?? 0}:${streamingText.length}`);

  // A lone Markdown opener can arrive a chunk before the words it formats.
  const visibleText = /[^\s|#*>`_~-]/u.test(streamingText) ? streamingText : '';
  const wordsPaused = useWordsPaused(visibleText, liveActivity?.phase ?? null);
  // Words the agent went on from, or that stopped coming, stand above the live row, which says what it does now.
  const wordsAboveRow = streamingCommentary || wordsPaused;
  const replyText = liveWork && wordsAboveRow ? '' : visibleText;

  const latest = useStickToLatest(navigationRef);
  const jumpToLatest = latest.stick;
  // Streamed text, what the live row tells and that row coming back under paused words grow the list without a new row.
  const growth = `${streamingText.length}:${streamingReasoning.length}:${liveWork ? foldVersion : 0}:${wordsPaused}`;
  useEffect(() => {
    const frame = requestAnimationFrame(latest.follow);
    return () => cancelAnimationFrame(frame);
  }, [growth, latest.follow]);

  // Sending a message shows the newest one, wherever the person had scrolled;
  // a turn something else started (a schedule, an agent) leaves the view alone,
  // and so does older history paging in above.
  const previousTail = useRef({ workspaceId, id: events.at(-1)?.id });
  useEffect(() => {
    const tail = events.at(-1)?.id;
    const previous = previousTail.current;
    previousTail.current = { workspaceId, id: tail };
    if (previous.workspaceId !== workspaceId || previous.id === tail) return;
    // Only inspect appended events. Discovering the prompt of a partly loaded
    // turn by scrolling back is not the person sending a new message.
    for (let index = events.length - 1; index >= 0; index--) {
      const event = events[index];
      if (!event || event.id === previous.id) break;
      if (event.type === 'user_prompt') {
        if (!event.origin) jumpToLatest();
        break;
      }
    }
  }, [events, workspaceId, jumpToLatest]);

  // The Agents pane points back at the turn a work opened: scroll there and
  // mark it a moment, so the eye finds it.
  useEffect(() => {
    if (!workspaceId) return undefined;
    return onShowInChat((asked, eventId) => {
      if (asked !== workspaceId) return;
      const index = nodes.findIndex((node) => containsToolAnchor(node, eventId));
      if (index < 0) return;
      navigationRef.current?.scrollToIndex({ index, align: 'center', behavior: 'auto' });
      window.setTimeout(() => {
        const row = document.querySelector<HTMLElement>(`[data-event-id="${CSS.escape(eventId)}"]`);
        if (!row) return;
        row.dataset.flash = 'true';
        window.setTimeout(() => delete row.dataset.flash, 1600);
      }, 120);
    });
  }, [workspaceId, nodes]);

  // A page can move the raw cursor while adding only steps to one folded row,
  // or no rendered events at all. Keep reading while near the start.
  const oldestEventId = events[0]?.id;
  useEffect(() => {
    if (hasOlder && atTop && onReachedTop) onReachedTop();
  }, [atTop, hasOlder, nodes.length, oldestEventId, oldestCursor, onReachedTop]);

  // A direct answer has no work to disclose. Retire the initial placeholder
  // on the first word, so finishing the answer cannot remove a row above it.
  const hideEmptyWait = Boolean(replyText && liveWork && !liveWork.comment && liveWork.steps === 0);
  const visibleNodes = useMemo(() => hideEmptyWait ? nodes.slice(0, -1) : nodes, [hideEmptyWait, nodes]);
  const rowKeys = useTranscriptKeys(visibleNodes, workspaceId, Boolean(replyText));

  return (
    // One catalog fetch for the whole transcript; every tool row reads the
    // declared icon from context rather than asking for it per row.
    <ModeTranscriptContext.Provider value={modes}>
    <PlanNextContext.Provider value={onPlanNext}>
    <ToolIconProvider workspaceId={workspaceId}>
    <ImagePreviewProvider value={onPreviewImage ?? null}>
    <AttachmentReaderProvider workspaceId={workspaceId}>
    <PictureReaderProvider workspaceId={workspaceId}>
    <AgentWorkLinkProvider workspaceId={workspaceId ?? null}>
    {/* Relative wrapper so the jump-to-latest button can float over the
        scroller without joining the virtualised content. */}
    <div className="transcript">
      <div className="transcript__history-slot">
        {atTop && hasOlder && <HistoryLoadStatus loading={loadingOlder} />}
      </div>
      <TranscriptViewport
        key={workspaceId}
        ref={navigationRef}
        nodes={visibleNodes}
        rowKeys={rowKeys}
        streaming={Boolean(streamingText || streamingReasoning)}
        scrollerRef={latest.scrollerRef}
        onNearStart={setAtTop}
        onAtEnd={setAtBottom}
        row={(node) => {
          const e = node.kind === 'block' && node.block.kind === 'event' ? node.block.event : undefined;
          if (e?.type === 'assistant_message' && e.stopReason !== 'tool_use' && !modes.outcomes.has(e.id)) {
            return <div className="transcript__row"><AssistantMessageEntry event={e} text={e.content} /></div>;
          }
          return <Row node={node} workspaceId={workspaceId}
            liveText={node === liveWork && wordsAboveRow ? visibleText : undefined}
            writing={node === liveWork && Boolean(visibleText)}
            wordsPaused={node === liveWork && wordsPaused}
            streamingReasoning={node === liveWork && !visibleText ? streamingReasoning : undefined}
            liveActivity={node === liveWork ? liveActivity : null}
            waitingForApproval={node === liveWork ? waitingForApproval : false}
            connectionPhase={node === liveWork ? connectionPhase : undefined}
            onPreviewImage={onPreviewImage} foldVersion={foldVersion} />;
        }}
        tail={replyText ? (
          <div className="transcript__row"><AssistantMessageEntry text={replyText} streaming /></div>
        ) : !liveWork && streamingReasoning ? (
          <div className="transcript__row"><TraceEntry kind="reasoning"><StreamingReasoning text={streamingReasoning} /></TraceEntry></div>
        ) : null}
      />
      <JumpToLatest visible={!atBottom} unread={newBelow} onJump={jumpToLatest} />
    </div>
    </AgentWorkLinkProvider>
    </PictureReaderProvider>
    </AttachmentReaderProvider>
    </ImagePreviewProvider>
    </ToolIconProvider>
    </PlanNextContext.Provider>
    </ModeTranscriptContext.Provider>
  );
}
