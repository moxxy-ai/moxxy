import { createContext, useContext, useMemo } from 'react';
import type { ToolCallBlockData } from '@moxxy/chat-model';
import type { RenderNode } from '@moxxy/client-core';
import type { ToolImage } from '@moxxy/sdk/tool-display';
import { resultImagesOf, rowImagesOf, type ResultImage } from './result-images';

/** True inside a transcript row whose result images already show beside it. */
export const ResultImagesShown = createContext(false);

/**
 * The result images of one transcript row, or null when it has none.
 * `foldVersion` changes when a settled block gains its outcome in place.
 */
export function useResultImages(node: RenderNode, foldVersion: number): ReadonlyArray<ResultImage> | null {
  return useMemo(() => {
    const images = resultImagesOf(node);
    return images.length > 0 ? images : null;
  }, [node, foldVersion]);
}

/** The pictures a tool's own row draws, leaving out the ones already shown for its turn. */
export function useRowImages(outcome: ToolCallBlockData['outcome']): ReadonlyArray<ToolImage> {
  const shownAbove = useContext(ResultImagesShown);
  return rowImagesOf(outcome, shownAbove);
}
