import React from 'react';
import { EventEmitter } from 'node:events';
import { render } from 'ink';
import { describe, expect, it } from 'vitest';
import { AssistantBlock } from './AssistantBlock.js';

// The terminal is the boundary: a stream that keeps what ink writes.
function frameOf(element: React.ReactElement): string {
  const out = Object.assign(new EventEmitter(), {
    columns: 120,
    rows: 40,
    isTTY: false,
    frames: [] as string[],
    write(chunk: string) {
      out.frames.push(chunk);
      return true;
    },
  });
  const app = render(element, { stdout: out as never, debug: true, patchConsole: false });
  app.unmount();
  return out.frames.join('');
}

describe('AssistantBlock', () => {
  it('shows the path of a file an agent cites instead of its directive', () => {
    const frame = frameOf(
      React.createElement(AssistantBlock, {
        content: 'Gotowe.\n\n:codex-file-citation{path="/Users/me/raport.xlsx" purpose="output"}',
      }),
    );
    expect(frame).toContain('/Users/me/raport.xlsx');
    expect(frame).not.toContain('codex-file-citation');
  });
});
