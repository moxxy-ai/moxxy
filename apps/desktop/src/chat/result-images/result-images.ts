import { toolImagesResultOf, type Block as FoldedBlock, type ToolCallBlockData } from '@moxxy/chat-model';
import type { RenderNode } from '@moxxy/client-core';
import { isWorkingScreenshot, type ToolImage } from '@moxxy/sdk/tool-display';

/** A picture a tool returned, and the tool that returned it. */
export interface ResultImage {
  readonly tool: string;
  readonly image: ToolImage;
}

type Outcome = ToolCallBlockData['outcome'];

/**
 * The pictures a row of the transcript holds behind its disclosure: what a tool
 * made or showed (a generated image, an image the agent looked at), never the
 * screenshots a tool took only to see where to act next. Those stay in the
 * details, like the Media library leaves them out.
 *
 * A lone tool call at the top of the transcript draws its own pictures, so it
 * holds none here. The same picture shows once.
 */
export function resultImagesOf(node: RenderNode): ResultImage[] {
  const found: ResultImage[] = [];
  const add = (tool: string, outcome: Outcome): void => {
    for (const image of resultImagesOfCall(outcome)) {
      if (!found.some((seen) => seen.image.base64 === image.base64)) found.push({ tool, image });
    }
  };
  const fromBlock = (block: FoldedBlock): void => {
    if (block.kind === 'tool-call') add(block.request.name, block.outcome);
    else if (block.kind === 'skill-scope') block.children.forEach(fromBlock);
    else if (block.kind === 'live-tools') for (const call of block.calls) add(call.request.name, call.outcome);
  };
  const fromNode = (inner: RenderNode): void => {
    if (inner.kind === 'work') inner.nodes.forEach(fromNode);
    else if (inner.kind === 'tool-group') for (const tool of inner.tools) add(tool.request.name, tool.outcome);
    else if (inner.kind === 'block') fromBlock(inner.block);
  };
  if (node.kind === 'block' && node.block.kind === 'tool-call') return found;
  fromNode(node);
  return found;
}

/** The pictures of one call that are its result, not a working screenshot. */
function resultImagesOfCall(outcome: Outcome): ReadonlyArray<ToolImage> {
  const shown = toolImagesResultOf(outcome);
  if (!shown || outcome?.type !== 'tool_result' || isWorkingScreenshot(outcome.output)) return [];
  return shown.images;
}

/**
 * The pictures a tool's own row draws. Under a row that already shows the
 * turn's result images, the row keeps only its working screenshots, so no
 * picture shows twice.
 */
export function rowImagesOf(outcome: Outcome, resultsShownAbove: boolean): ReadonlyArray<ToolImage> {
  const shown = toolImagesResultOf(outcome);
  if (!shown) return [];
  if (!resultsShownAbove) return shown.images;
  return outcome?.type === 'tool_result' && isWorkingScreenshot(outcome.output) ? shown.images : [];
}
