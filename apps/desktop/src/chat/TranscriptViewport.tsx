import { forwardRef, type ReactNode } from 'react';
import type { RenderNode } from '@moxxy/client-core';
import { useTranscriptViewport, type TranscriptNavigation, type TranscriptWindowOptions } from './useTranscriptViewport';

interface Props extends TranscriptWindowOptions {
  readonly row: (node: RenderNode) => ReactNode;
  readonly tail: ReactNode;
}

export const TranscriptViewport = forwardRef<TranscriptNavigation, Props>(function TranscriptViewport(props, ref) {
  const { nodes, row, tail } = props;
  const { attach, virtual, edges } = useTranscriptViewport(props, Boolean(tail), ref);
  return <div
    ref={attach}
    data-testid="transcript"
    className="transcript__scroller"
    onScroll={edges}
    onWheelCapture={virtual.cancelScroll}
    onTouchStart={virtual.cancelScroll}
  >
    <div ref={virtual.containerRef} className="transcript__items">
      {virtual.getVirtualItems().map(item => {
        const node = nodes[item.index];
        return <div key={item.key} data-index={item.index} className="transcript__item" ref={virtual.measureElement}>
          {node ? row(node) : tail}
        </div>;
      })}
    </div>
  </div>;
});
