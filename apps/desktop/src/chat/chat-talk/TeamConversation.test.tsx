import { requestSourceTurn } from './useSourceTurn';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { MoxxyEvent } from '@moxxy/sdk';
import { Transcript } from '../Transcript';
import { withTranscriptLayout } from '../transcript-test-layout';

withTranscriptLayout();
afterEach(cleanup);

function conversation() {
  const events: MoxxyEvent[] = [];
  function add(turnId: string, fields: object) {
    const seq = events.length + 1;
    events.push({ id: String(seq), ts: 1000 * seq, sessionId: 'desk', seq, turnId, source: 'user', ...fields } as MoxxyEvent);
  }
  function send(turnId: string, peer: string) {
    const callId = 'c-' + peer;
    const display = { kind: 'chat-message', messageId: peer, chatId: peer, chatName: peer, message: 'Ask ' + peer, delivery: 'sent' };
    add(turnId, { type: 'tool_call_requested', source: 'model', name: 'message_chat', input: {}, callId });
    add(turnId, { type: 'tool_result', source: 'tool', callId, ok: true, output: { display } });
  }
  function reply(peer: string, text: string, content: string, conversationId = 'lead') {
    const chat = { sessionId: peer, role: 'reply', messageId: peer, conversationId, hop: 1, outcome: 'answered' };
    add(peer, { type: 'user_prompt', text, origin: { kind: 'chat', name: peer, chat } });
    add(peer, { type: 'assistant_message', content, source: 'model', stopReason: 'end_turn' });
  }
  add('lead', { type: 'user_prompt', text: 'Plan the launch' });
  return { events, add, send, reply };
}

it('folds repeated handoffs under one team row and restores the original messages in place', () => {
  const { events, send, reply } = conversation();
  const team = ['Design', 'Copy', 'Review'];
  for (const peer of team) send('lead', peer);
  for (const peer of team) reply(peer, peer + ' is waiting for the brief.', 'Thanks, waiting for the brief.');
  reply('Research', 'We found a conflict in the dates.', 'Please check the calendar.');
  render(<Transcript events={events} workspaceId="desk" extensions={[]} streamingText="" />);
  const fold = screen.getByRole('button', { name: /3 updates/ });
  expect(fold).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByText('Thanks, waiting for the brief.')).toBeNull();
  expect(screen.queryByText('Ask Review')).toBeNull();
  expect(screen.getByText('Plan the launch')).toBeVisible();
  expect(screen.getByText('We found a conflict in the dates.')).toBeVisible();
  fireEvent.click(fold);
  expect(screen.getAllByText('Thanks, waiting for the brief.')).toHaveLength(3);
  expect(screen.getByText('Review is waiting for the brief.')).toBeVisible();
});

it('keeps the team report in front of late confirmations, with its sections and history available', () => {
  const { events, send, reply } = conversation();
  send('lead', 'Copy');
  send('lead', 'Design');
  reply('Copy', 'I have the text.', '# Launch\n\nFor small teams.\n\n## Film\n\nShow the team.\n\n**Posts**\n\nThree ideas.');
  reply('Design', 'Sent the last change.', 'Thanks, received.');
  render(<Transcript events={events} workspaceId="desk" extensions={[]} streamingText="" chatName="Manager" />);
  expect(screen.getByText('Plan the launch')).toBeVisible();
  expect(screen.getByText('Manager')).toBeVisible();
  expect(screen.getByText('Team response')).toBeVisible();
  expect(screen.getByRole('button', { name: /Team activity/ })).toHaveTextContent('6s');
  expect(screen.getByText('For small teams.')).toBeVisible();
  expect(screen.queryByText('Thanks, received.')).toBeNull();
  const posts = screen.getByText('Posts').closest('details');
  expect(posts).not.toHaveAttribute('open');
  fireEvent.click(screen.getByText('Posts'));
  expect(posts).toHaveAttribute('open');
  expect(screen.getByText('Three ideas.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Team activity/ }));
  expect(screen.getByText('Thanks, received.')).toBeVisible();
});

it('does not fold another task or a failed delivery into a result', () => {
  const { events, add, send, reply } = conversation();
  send('lead', 'Copy');
  reply('Copy', 'Here it is.', '# Draft\n\n## Text\n\nCopy.');
  add('next', { type: 'user_prompt', text: 'Follow up' });
  add('failed', { type: 'user_prompt', text: 'Chat not available', origin: { kind: 'chat', name: 'Other',
    chat: { sessionId: 'other', messageId: 'failed', conversationId: 'next', role: 'reply', outcome: 'unread', hop: 1 } } });
  render(<Transcript events={events} extensions={[]} streamingText="" />);
  expect(screen.getByText('Follow up')).toBeVisible();
  expect(screen.getByText('Chat not available')).toBeVisible();
});

it('leaves substantive messages in separate conversations visible even with identical acknowledgements', () => {
  const { events, send, reply } = conversation();
  send('lead', 'Design');
  send('lead', 'Copy');
  reply('Design', 'We need a decision.', 'Thank you.');
  reply('Copy', 'We need a review.', 'Thank you.', 'other');
  render(<Transcript events={events} extensions={[]} streamingText="" />);
  expect(screen.getByText('We need a review.')).toBeVisible();
  expect(screen.queryByRole('button', { name: /updates/ })).toBeNull();
});

it('does not hide new information just because the lead acknowledged it twice', () => {
  const { events, send, reply } = conversation();
  send('lead', 'Design');
  send('lead', 'Copy');
  reply('Design', 'Launch is blocked.', 'Thank you.');
  reply('Copy', 'The date changed.', 'Thank you.');
  render(<Transcript events={events} extensions={[]} streamingText="" />);
  expect(screen.getByText('The date changed.')).toBeVisible();
  expect(screen.getByText('Launch is blocked.')).toBeVisible();
});

it('opens folded team activity when following a link to a source turn', async () => {
  const { events, send, reply } = conversation();
  send('lead', 'Copy');
  reply('Copy', 'This was the source.', '# Campaign\n\n## Film\n\nStoryboard.');
  render(<Transcript events={events} workspaceId="desk" extensions={[]} streamingText="" />);
  expect(screen.queryByText('This was the source.')).toBeNull();
  act(() => requestSourceTurn('desk', 'Copy'));
  expect(await screen.findByText('This was the source.')).toBeVisible();
});

it('uses a real final timed quote for the inset and keeps the full shot list available', () => {
  const { events, send, reply } = conversation();
  send('lead', 'Creative');
  const film = ['# Film', 'Opening', '**Shots**', '- **0–2 s:** Start.\n- **2–9 s:** Presenter. „A real quote.”', '**Posts**', 'One post.'];
  reply('Creative', 'All set.', film.join('\n\n'));
  render(<Transcript events={events} extensions={[]} streamingText="" />);
  expect(screen.getByText('2–9 s')).toBeVisible();
  expect(screen.getByText('A real quote.')).toBeVisible();
  fireEvent.click(screen.getByText('Shots'));
  expect(screen.getByText('0–2 s:')).toBeVisible();
});

it('does not reformat code fences, link references or ordinary single-chat answers', () => {
  const { events, send, reply } = conversation();
  send('lead', 'Copy');
  reply('Copy', 'Code sample', '# Release\n\n~~~md\n## Example\ntext\n~~~');
  render(<Transcript events={events} extensions={[]} streamingText="" />);
  expect(screen.queryByText('Team response')).toBeNull();
  expect(screen.getByText('Code sample')).toBeVisible();
});

it('opens a long activity history at its first message instead of following the last receipt', async () => {
  const { events, send, reply } = conversation();
  for (let i = 0; i < 12; i++) send('lead', 'Peer' + i);
  for (let i = 0; i < 11; i++) reply('Peer' + i, 'Checked ' + i, 'Waiting for the others.');
  reply('Peer11', 'Finished.', '# Campaign\n\n## Film\n\nStoryboard.');
  render(<Transcript events={events} extensions={[]} streamingText="" />);
  const fold = screen.getByRole('button', { name: /Team activity/ });
  fireEvent.click(fold);
  await waitFor(() => {
    expect(screen.getByTestId('transcript').scrollTop).toBeLessThan(220);
    expect(screen.getByText('Ask Peer0')).toBeVisible();
  });
  expect(fold).toHaveAttribute('aria-expanded', 'true');
});
