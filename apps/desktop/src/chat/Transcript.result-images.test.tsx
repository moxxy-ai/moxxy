import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { asEventId, asSessionId, asToolCallId, asTurnId, type MoxxyEvent } from '@moxxy/sdk';
import { withTranscriptLayout } from './transcript-test-layout';
import { Transcript } from './Transcript';

afterEach(cleanup);
withTranscriptLayout();

const sessionId = asSessionId('images-session');
const turnId = asTurnId('images-turn');
const stamp = (seq: number) => ({ id: asEventId(String(seq)), seq, ts: seq * 1000, sessionId, turnId });
const PICTURE = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const SCREEN = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

function call(seq: number, id: string, name: string, output: unknown): MoxxyEvent[] {
  const callId = asToolCallId(id);
  return [
    { ...stamp(seq), type: 'tool_call_requested', source: 'model', callId, name, input: { prompt: id } },
    { ...stamp(seq + 1), type: 'tool_result', source: 'tool', callId, ok: true, output },
  ];
}

const prompt: MoxxyEvent = { ...stamp(1), type: 'user_prompt', source: 'user', text: 'Draw me a cat.' };
const generated = call(2, 'draw', 'image_generation', { forModel: 'A cat.', mediaType: 'image/png', base64: PICTURE });
const looked = call(4, 'click', 'computer_click', { mediaType: 'image/png', base64: SCREEN, retention: 'working' });
const listed = call(6, 'list', 'Bash', 'cat.png');
const answer: MoxxyEvent = { ...stamp(8), type: 'assistant_message', source: 'model', content: 'Here is your cat.', stopReason: 'end_turn' };

function transcript(events: MoxxyEvent[]) {
  return <Transcript events={events} extensions={[]} streamingText="" />;
}

const previews = () => screen.queryAllByRole('button', { name: /^Preview .* returned$/ });
const comment: MoxxyEvent = { ...stamp(10), type: 'assistant_message', source: 'model', content: 'Drawing it now.', stopReason: 'tool_use' };
const longer = [prompt, comment, ...call(11, 'plan', 'Bash', 'planned'), ...call(13, 'draw2', 'image_generation', { mediaType: 'image/png', base64: PICTURE }), ...call(15, 'check', 'Bash', 'ok'), { ...answer, ...stamp(17) } as MoxxyEvent];

/** Opens every closed disclosure, the nested ones too. */
function openAll(): void {
  for (let round = 0; round < 5; round++) {
    const closed = screen.queryAllByRole('button').filter((button) => button.getAttribute('aria-expanded') === 'false');
    if (closed.length === 0) return;
    for (const button of closed) fireEvent.click(button);
  }
}

describe('images a turn produced', () => {
  it('shows a result image while the tool activity stays folded', async () => {
    render(transcript([prompt, ...generated, ...listed, answer]));
    expect(await screen.findByText('Here is your cat.')).toBeVisible();
    expect(screen.queryAllByRole('button').filter((button) => button.getAttribute('aria-expanded') === 'true')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Preview the image image_generation returned' })).toBeVisible();
  });

  it('shows a result image while the work stays folded', async () => {
    render(transcript(longer));
    const work = await screen.findByTestId('block-work-group');
    expect(within(work).getAllByRole('button')[0]).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'Preview the image image_generation returned' })).toBeVisible();
  });

  it('keeps working screenshots inside the folded work', async () => {
    render(transcript([prompt, ...generated, ...looked, ...listed, answer]));
    await screen.findByText('Here is your cat.');
    expect(previews()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /computer_click/ })).toBeNull();
  });

  it('shows each result image once when everything is opened', async () => {
    render(transcript(longer));
    await screen.findByTestId('block-work-group');
    openAll();
    expect(previews()).toHaveLength(1);
  });

  it('still shows a working screenshot inside the opened details', async () => {
    render(transcript([prompt, ...generated, ...looked, ...listed, answer]));
    await screen.findByText('Here is your cat.');
    openAll();
    expect(screen.getByRole('button', { name: 'Preview the image computer_click returned' })).toBeVisible();
    expect(previews()).toHaveLength(2);
  });

  it('shows nothing extra for a turn without images', async () => {
    render(transcript([prompt, ...call(2, 'a', 'Bash', 'ok'), ...call(4, 'b', 'Bash', 'ok'), answer]));
    await screen.findByText('Here is your cat.');
    expect(previews()).toHaveLength(0);
  });
});
