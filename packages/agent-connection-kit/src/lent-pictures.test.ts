/**
 * Working screenshots Moxxy's tools lend an agent, remembered by content so a
 * copy the agent's own tool echoes back is known as one (OpenCode runs Moxxy's
 * tools inside its `execute` tool and reports their pictures again).
 */
import { describe, expect, it } from 'vitest';
import { z } from 'zod/v3';
import { defineTool, type AgentStepHost } from '@moxxy/sdk';
import { LentWorkingPictures } from './lent-pictures.js';
import { moxxyToolsHandler } from './moxxy-tools.js';

const working = (base64: string, more: string[] = []) => ({
  mediaType: 'image/jpeg',
  base64,
  forModel: 'Screen',
  retention: 'working' as const,
  ...(more.length ? { moreImages: more.map((b) => ({ mediaType: 'image/jpeg', base64: b })) } : {}),
});

describe('working pictures lent to an agent', () => {
  it('knows a working screenshot it was told about, and every picture of it, by content', () => {
    const lent = new LentWorkingPictures();
    lent.note(working('SHOT', ['MORE']));

    expect(lent.has('SHOT')).toBe(true);
    expect(lent.has('MORE')).toBe(true);
    expect(lent.has('OTHER')).toBe(false);
  });

  it('ignores a picture that is not a working screenshot, such as an image a tool returned as a result', () => {
    const lent = new LentWorkingPictures();
    lent.note({ mediaType: 'image/png', base64: 'RESULT', forModel: 'chart' });
    lent.note('text');

    expect(lent.has('RESULT')).toBe(false);
  });

  it('forgets the oldest once it holds as many as it may', () => {
    const lent = new LentWorkingPictures(2);
    lent.note(working('A'));
    lent.note(working('B'));
    lent.note(working('C'));

    expect([lent.has('A'), lent.has('B'), lent.has('C')]).toEqual([false, true, true]);
  });

  it('is told about every working screenshot a Moxxy tool returns to the agent', async () => {
    const shoot = defineTool({ name: 'computer_click', description: 'Click', inputSchema: z.object({}), handler: async () => 'unused' });
    const host: Pick<AgentStepHost, 'runTool'> = { runTool: async () => ({ ok: true, output: working('CLICKED') }) };
    const lent = new LentWorkingPictures();

    await moxxyToolsHandler([shoot], host, [], { lentPictures: lent }).call('computer_click', {}, new AbortController().signal);

    expect(lent.has('CLICKED')).toBe(true);
  });
});
