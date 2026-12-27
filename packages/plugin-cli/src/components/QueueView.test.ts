import React from 'react';
import { EventEmitter } from 'node:events';
import { render } from 'ink';
import { describe, expect, it } from 'vitest';
import type { QueuedMessage } from '../session/use-turn-runner.js';
import { QueueView, type QueueViewProps } from './QueueView.js';

/** The strip as ink draws it on a terminal of this width, without the rule above it. */
function strip(props: QueueViewProps, columns = 100): string[] {
  const out = Object.assign(new EventEmitter(), {
    columns,
    rows: 40,
    isTTY: false,
    drawn: '',
    write(chunk: string) {
      out.drawn = chunk;
      return true;
    },
  });
  const app = render(React.createElement(QueueView, props), { stdout: out as never, debug: true, patchConsole: false });
  const lines = out.drawn.split('\n').filter((line) => line.trim() && !line.includes('──'));
  app.unmount();
  return lines.map((line) => line.trimEnd());
}

const message = (text: string): QueuedMessage => ({ text, attachments: [] });
const one = message('fetch the latest stats');
const two = message('and send them');

describe('QueueView', () => {
  it('shows the first message, how many follow and the keys', () => {
    expect(strip({ messages: [one, two], priority: null, editing: null })).toEqual([
      '↑ queued: fetch the latest stats · +1 more · ↑ edit · ⌃t send · ⌃b drop',
    ]);
    expect(strip({ messages: [two], priority: one, editing: null })).toEqual([
      '↑ next: fetch the latest stats · +1 more · ↑ edit · ⌃t send · ⌃b drop',
    ]);
  });

  it('keeps one line with every key on a narrow terminal', () => {
    const lines = strip({ messages: [message('a long message '.repeat(10)), two], priority: null, editing: null }, 60);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^↑ queued: a long .*… · \+1 more · ↑ edit · ⌃t send · ⌃b drop$/);
  });

  it('says which message is edited and how the edit ends', () => {
    expect(strip({ messages: [one, two], priority: null, editing: two })).toEqual([
      '↑ editing 2 of 2 · Enter save · Esc cancel · ↑ next message',
    ]);
    expect(strip({ messages: [two], priority: one, editing: one })).toEqual([
      '↑ editing 1 of 2 · Enter save · Esc cancel · ↑ next message',
    ]);
    expect(strip({ messages: [one], priority: null, editing: one })).toEqual([
      '↑ editing the queued message · Enter save · Esc cancel',
    ]);
  });

  it('is gone when nothing waits', () => {
    expect(strip({ messages: [], priority: null, editing: null })).toEqual([]);
  });
});
