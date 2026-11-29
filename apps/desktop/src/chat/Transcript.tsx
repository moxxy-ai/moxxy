import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso';
import type { MoxxyEvent } from '@moxxy/sdk';
import {
  blocksEquivalent,
  IncrementalFold,
  type Block as FoldedBlock,
  type CompactToolMap,
} from '@moxxy/chat-model';
import { buildRenderNodes, keyOfNode, onShowInChat, type Extension, type RenderNode } from '@moxxy/client-core';
import { AgentWorkLinkProvider } from './agent-work-link';
import { BlockView, StreamingAssistant } from './BlockView';
import { AttachmentReaderProvider } from './attachments/AttachmentReaderContext';
import { ToolIconProvider } from './ToolIconContext';
import { ImagePreviewProvider } from './image-preview/ImagePreviewContext';
import { ToolGroupView } from './ToolGroupView';
import { ExtensionCard } from './ExtensionCard';
import { ThinkingIndicator } from './ThinkingIndicator';
import { StreamingReasoning } from './blocks/StreamingReasoning';
import { ThinkingGroupView } from './blocks/ReasoningBlock';
import { TraceEntry } from './trace/TraceEntry';
import { JumpToLatest, useNewContentBelow } from './JumpToLatest';
import { useStickToLatest } from './useStickToLatest';
import type { ImagePreviewItem } from './image-preview/types';
import { transcriptNodes } from './transcript-nodes';
import { WorkGroupView } from './WorkGroupView';
import { ModeTranscriptContext } from './modes/ModeTranscriptContext';
import { PlanNextContext, type AnswerPlan } from './modes/plan-next';
import { readModeEvents } from './modes/mode-events';

interface TranscriptProps {
  readonly events: ReadonlyArray<MoxxyEvent>;
  readonly extensions: ReadonlyArray<Extension>;
  readonly streamingText: string;
  /** Live thinking text for the active turn (reasoning models); shown as a
   *  dim preview before the answer text starts arriving. */
  readonly streamingReasoning?: string;
  readonly sending?: boolean;
  /** Forwarded into ExtensionCard for the dismiss control. */
  readonly workspaceId?: string;
  /** True when older history can be paged in by scrolling to the top. */
  readonly hasOlder?: boolean;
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

/** A row a group can grow over as older history pages in: a tool, a thought, or a turn's work. */
function toolAnchorId(node: RenderNode): string | null {
  if (node.kind === 'work') {
    const last = node.nodes.at(-1);
    return last ? toolAnchorId(last) : null;
  }
  if (node.kind === 'tool-group') return node.tools.at(-1)?.id ?? null;
  if (node.kind === 'thinking') return node.events.at(-1)?.id ?? null;
  if (node.kind === 'block' && (node.block.kind === 'tool-call' || node.block.kind === 'event')) return node.block.id;
  return null;
}

function containsToolAnchor(node: RenderNode, anchorId: string): boolean {
  if (node.kind === 'work') return node.nodes.some((inner) => containsToolAnchor(inner, anchorId));
  if (node.kind === 'tool-group') return node.tools.some((tool) => tool.id === anchorId);
  if (node.kind === 'thinking') return node.events.some((event) => event.id === anchorId);
  return node.kind === 'block' && node.block.id === anchorId;
}

function findAnchoredIndex(nodes: ReadonlyArray<RenderNode>, previousHead: RenderNode): number {
  const previousKey = keyOf(previousHead);
  const exact = nodes.findIndex((node) => keyOf(node) === previousKey);
  if (exact >= 0) return exact;

  const anchorId = toolAnchorId(previousHead);
  if (!anchorId) return -1;
  return nodes.findIndex((node) => containsToolAnchor(node, anchorId));
}

interface RowProps {
  readonly streamingReasoning?: string;
  readonly node: RenderNode;
  readonly workspaceId?: string;
  readonly onPreviewImage?: (image: ImagePreviewItem) => void;
  readonly foldVersion: number;
}

function Row(props: RowProps): JSX.Element {
  return (
    <div className="transcript__row">
      <NodeView {...props} />
    </div>
  );
}

function NodeView({ node, workspaceId, onPreviewImage, foldVersion, streamingReasoning }: RowProps): JSX.Element {
  const renderStep = (step: RenderNode) => (
    <NodeView node={step} workspaceId={workspaceId} onPreviewImage={onPreviewImage} foldVersion={foldVersion} />
  );
  return (
    <>
      {node.kind === 'ext' ? (
        <ExtensionCard ext={node.ext} workspaceId={workspaceId} />
      ) : node.kind === 'work' ? (
        <WorkGroupView group={node} streamingReasoning={streamingReasoning} compact={node.compactStep && renderStep(node.compactStep)}>
          {() => node.nodes.map((inner) => (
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

/** Room above the first entry. A list header, because the scroller itself is
 *  measured by Virtuoso and cannot take padding. */
function TranscriptLead(): JSX.Element {
  return <div className="transcript__lead" aria-hidden />;
}

/** Virtuoso's `firstItemIndex` must decrease by exactly the number of
 *  rows prepended so the scroll position stays anchored. Start high so it
 *  never goes negative across a long session of scroll-ups. */
const BASE_FIRST_INDEX = 1_000_000;

/**
 * Virtualised transcript. Only the visible window mounts to the DOM, so a
 * workspace with thousands of messages stays smooth. `followOutput` pins
 * to the latest turn unless the user scrolls up; `startReached` +
 * `firstItemIndex` page in older history (Phase 7 cursor pagination)
 * without jumping the scroll position.
 */
export function Transcript({
  events,
  extensions,
  streamingText,
  streamingReasoning = '',
  sending,
  workspaceId,
  hasOlder,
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

  const virtuosoRef = useRef<VirtuosoHandle>(null);

  // Mirrors Virtuoso's at-bottom flag. Starts true: `initialTopMostItemIndex`
  // mounts the list at the bottom, so the jump affordance must not flash
  // before the first `atBottomStateChange` callback lands.
  const [atBottom, setAtBottom] = useState(true);
  const [atTop, setAtTop] = useState(false);

  // Changes on APPENDS only (new last row or streaming chunk) — stable
  // across upward-pagination prepends, so paging in history never fakes an
  // unread hint or flickers the jump button.
  const lastNode = nodes.length > 0 ? nodes[nodes.length - 1] : undefined;
  const liveWork = lastNode?.kind === 'work' && lastNode.active ? lastNode : undefined;
  const lastKey = lastNode ? keyOf(lastNode) : '';
  const newBelow = useNewContentBelow(atBottom, `${lastKey}:${liveWork?.steps ?? 0}:${streamingText.length}`);

  // Follows the newest text until the person scrolls up. `align: 'end'` on
  // the LAST index also accounts for the Footer (the in-flight streaming
  // bubble), landing fully at the bottom.
  const latest = useStickToLatest(virtuosoRef);
  const jumpToLatest = latest.stick;
  // Streamed text and steps of the live row grow the list without a new row.
  const growth = `${streamingText.length}:${streamingReasoning.length}:${liveWork?.steps ?? 0}`;
  useEffect(() => {
    const frame = requestAnimationFrame(latest.follow);
    return () => cancelAnimationFrame(frame);
  }, [growth, latest.follow]);

  // Sending a message shows the newest one, wherever the person had scrolled;
  // a turn something else started (a schedule, an agent) leaves the view alone,
  // and so does older history paging in above.
  const latestOwnPrompt = useMemo(() => {
    for (let at = events.length - 1; at >= 0; at -= 1) {
      const event = events[at]!;
      if (event.type === 'user_prompt') return event.origin === undefined ? event.id : null;
    }
    return null;
  }, [events]);
  const shownPrompt = useRef({ workspaceId, id: latestOwnPrompt });
  useEffect(() => {
    const shown = shownPrompt.current;
    shownPrompt.current = { workspaceId, id: latestOwnPrompt };
    if (shown.workspaceId !== workspaceId || latestOwnPrompt === null || latestOwnPrompt === shown.id) return;
    latest.stick();
  }, [latestOwnPrompt, workspaceId, latest]);

  // The Agents pane points back at the turn a work opened: scroll there and
  // mark it a moment, so the eye finds it.
  useEffect(() => {
    if (!workspaceId) return undefined;
    return onShowInChat((asked, eventId) => {
      if (asked !== workspaceId) return;
      const index = nodes.findIndex((node) => containsToolAnchor(node, eventId));
      if (index < 0) return;
      virtuosoRef.current?.scrollToIndex({ index, align: 'center', behavior: 'auto' });
      window.setTimeout(() => {
        const row = document.querySelector<HTMLElement>(`[data-event-id="${CSS.escape(eventId)}"]`);
        if (!row) return;
        row.dataset.flash = 'true';
        window.setTimeout(() => delete row.dataset.flash, 1600);
      }, 120);
    });
  }, [workspaceId, nodes]);

  // Virtuoso fires `startReached` on a top-edge transition. On cold start the
  // scroller can already be at the top before `hasOlder` flips on, so replay
  // the request when older history becomes available while the user is there.
  // A page can also land without moving the view: inside a long turn the steps
  // above the first visible prompt fold into one row, so the page only grows
  // that row and the scroller never leaves the top. Ask again whenever older
  // events arrive while the user is still there, or the history stops loading.
  const oldestEventId = events[0]?.id;
  useEffect(() => {
    if (hasOlder && atTop && onReachedTop) onReachedTop();
  }, [atTop, hasOlder, nodes.length, oldestEventId, onReachedTop]);

  // Track how many rows have been prepended so far and shift
  // firstItemIndex by that amount. Detect a prepend by finding where the
  // previous head row landed in the new list. Tool runs can merge across a
  // pagination boundary, so fall back to the previous head tool id when the
  // render-node key itself changes.
  const [firstItemIndex, setFirstItemIndex] = useState(BASE_FIRST_INDEX);
  const prevWorkspaceId = useRef<string | undefined>(workspaceId);
  const prevHeadNode = useRef<RenderNode | null>(null);
  useLayoutEffect(() => {
    const headNode = nodes[0] ?? null;
    if (prevWorkspaceId.current !== workspaceId) {
      prevWorkspaceId.current = workspaceId;
      prevHeadNode.current = headNode;
      setFirstItemIndex(BASE_FIRST_INDEX);
      return;
    }

    const previousHead = prevHeadNode.current;
    if (previousHead !== null && headNode !== null && keyOf(headNode) !== keyOf(previousHead)) {
      const idx = findAnchoredIndex(nodes, previousHead);
      if (idx > 0) setFirstItemIndex((v) => v - idx);
    }
    prevHeadNode.current = headNode;
  }, [nodes, workspaceId]);

  return (
    // One catalog fetch for the whole transcript; every tool row reads the
    // declared icon from context rather than asking for it per row.
    <ModeTranscriptContext.Provider value={modes}>
    <PlanNextContext.Provider value={onPlanNext}>
    <ToolIconProvider workspaceId={workspaceId}>
    <ImagePreviewProvider value={onPreviewImage ?? null}>
    <AttachmentReaderProvider workspaceId={workspaceId}>
    <AgentWorkLinkProvider workspaceId={workspaceId ?? null}>
    {/* Relative wrapper so the jump-to-latest button can float over the
        scroller without joining the virtualised content. */}
    <div className="transcript">
      <Virtuoso<RenderNode>
        ref={virtuosoRef}
        data={nodes as RenderNode[]}
        data-testid="transcript"
        className="transcript__scroller"
        // Only follow when the user is already at the bottom (scrolling up to
        // read is never interrupted). A newly-committed line scrolls SMOOTHLY;
        // during active streaming we pin instantly ('auto') so rapid chunks
        // don't stack overlapping smooth-scroll animations into lag/jank.
        followOutput={(isAtBottom) => (isAtBottom ? (streamingText ? 'auto' : 'smooth') : false)}
        // ~80px of slack so trackpad jitter / a sub-row nudge near the bottom
        // doesn't flip stick-to-bottom off (default is a razor-thin 4px).
        atBottomThreshold={80}
        scrollerRef={latest.scrollerRef}
        totalListHeightChanged={latest.follow}
        atTopStateChange={setAtTop}
        atBottomStateChange={setAtBottom}
        firstItemIndex={firstItemIndex}
        // The end of the last row: a long answer opens on its newest line, so
        // what arrives next is in reach and the list follows from there.
        initialTopMostItemIndex={{ index: Math.max(0, nodes.length - 1), align: 'end' }}
        {...(hasOlder && onReachedTop ? { startReached: onReachedTop } : {})}
        computeItemKey={(_i, node) => keyOf(node)}
        itemContent={(_i, node) => (
          <Row
            node={node}
            streamingReasoning={node === liveWork && !streamingText ? streamingReasoning : undefined}
            workspaceId={workspaceId}
            onPreviewImage={onPreviewImage}
            foldVersion={foldVersion}
          />
        )}
        components={{
          Header: TranscriptLead,
          Footer: () => (
            <div className="transcript__row transcript__tail">
              {streamingText ? (
                <TraceEntry kind="agent">
                  <StreamingAssistant text={streamingText} />
                </TraceEntry>
              ) : streamingReasoning && !liveWork ? (
                <TraceEntry kind="reasoning">
                  <StreamingReasoning text={streamingReasoning} />
                </TraceEntry>
              ) : sending && !liveWork ? (
                <TraceEntry kind="agent">
                  <ThinkingIndicator />
                </TraceEntry>
              ) : null}
            </div>
          ),
        }}
      />
      <JumpToLatest visible={!atBottom} unread={newBelow} onJump={jumpToLatest} />
    </div>
    </AgentWorkLinkProvider>
    </AttachmentReaderProvider>
    </ImagePreviewProvider>
    </ToolIconProvider>
    </PlanNextContext.Provider>
    </ModeTranscriptContext.Provider>
  );
}
