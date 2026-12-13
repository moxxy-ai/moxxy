import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { asSkillId, type MoxxyEvent } from '@moxxy/sdk';
import { skillAttachment } from '@moxxy/sdk/skill-mentions';
import { withTranscriptLayout } from '../transcript-test-layout';
import { Transcript } from '../Transcript';
import { EventBlockView } from '../blocks/EventBlockView';
import { requestSourceTurn } from './useSourceTurn';

withTranscriptLayout();
afterEach(cleanup);

function prompt(n: number) {
  return {
    id: 'evt-' + n, type: 'user_prompt', source: 'user', seq: n, turnId: 'turn-' + n,
    sessionId: 's', ts: 1, text: 'Message ' + n,
  } as MoxxyEvent;
}

describe('sources in chat', () => {
  it('puts a selected chat and a called skill inside the bubble only once, keeping the other sources', () => {
    const skill = skillAttachment({
      id: asSkillId('my/check'), scope: 'user', path: 'check.md', body: 'Review it.',
      frontmatter: { name: 'quality-check', label: 'Review', aliases: ['check'], description: 'Check the work.' },
    });
    const event = {
      ...prompt(1),
      text: '#Test review, run @check and ask @nobody about #123.',
      chats: [{ sessionId: 'tests', name: 'Test review' }, { sessionId: 'notes', name: 'Notes' }],
      attachments: [{ kind: 'file' as const, name: 'log.txt', content: 'log' }, skill],
      contexts: [{ sessionId: 'ops', name: 'Ops', turnId: 't', text: 'Ship Friday' }],
    };
    render(<EventBlockView event={event} />);
    const bubble = screen.getByTestId('block-user').querySelector('.bubble--user');
    expect(bubble).toContainElement(screen.getByRole('button', { name: 'Open #Test review' }));
    expect(bubble).toContainElement(screen.getByTitle('@check'));
    expect(bubble).toHaveTextContent('#Test review, run Review and ask @nobody about #123.');
    expect(bubble?.querySelectorAll('.prompt-mention')).toHaveLength(2);
    expect(screen.queryByText('quality-check skill')).toBeNull();
    expect(screen.getByText('log.txt')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Open #Notes' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Show source in #Ops' })).toBeVisible();
  });

  it('recognises earlier Computer Use prompts but never hides a real file named like a skill', () => {
    const event = {
      ...prompt(2), text: '@computer_use open the window, then @computer-control again',
      attachments: [
        { kind: 'file' as const, name: 'computer-control skill', content: 'my file' },
        { kind: 'file' as const, name: 'computer-control skill', content: 'The user called this skill with an @ mention: follow it for this request.\n\nBody' },
      ],
    };
    render(<EventBlockView event={event} />);
    expect(screen.getAllByText('Computer Use')).toHaveLength(2);
    expect(screen.getAllByText('computer-control skill')).toHaveLength(1);
  });

  it('keeps the chat and quote visible with the sent message on replay', () => {
    const event = {
      ...prompt(1),
      chats: [{ sessionId: 'tests', name: 'Test review' }],
      contexts: [{ sessionId: 'ops', name: 'Ops', turnId: 't', text: 'Ship Friday' }],
    };
    render(<EventBlockView event={event} />);
    expect(screen.getByRole('button', { name: 'Open #Test review' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Show source in #Ops' })).toHaveTextContent('Ship Friday');
  });

  it('opens the source turn when the other chat mounts, including after paging', async () => {
    requestSourceTurn('s', 'turn-2');
    const history = Array.from({ length: 60 }, (_, i) => prompt(i));
    let pages = 0;
    const { rerender } = render(<Transcript events={history.slice(20)} workspaceId="s" hasOlder
      extensions={[]} streamingText="" onReachedTop={() => { pages += 1; }} />);
    await waitFor(() => expect(pages).toBeGreaterThan(0));
    rerender(<Transcript events={history} workspaceId="s" extensions={[]} streamingText="" />);
    await waitFor(() => expect(screen.getByText('Message 2')).toBeVisible());
    expect(screen.getByTestId('transcript').scrollTop).toBeLessThan(400);
  });
});

it('collapses repeated exchanges with one chat without hiding the person’s own messages', async () => {
  const events = [prompt(0)];
  for (const id of ['one', 'two']) {
    const callId = 'c-' + id;
    const chat = { sessionId: 'peer', role: 'reply', messageId: id, conversationId: 'thread', hop: 1 };
    const display = { kind: 'chat-message', messageId: id, chatId: 'peer', chatName: 'Docs', message: 'Ask ' + id, delivery: 'sent' };
    const append = (fields: object) => events.push({ ...prompt(events.length), ...fields } as MoxxyEvent);
    append({ type: 'tool_call_requested', source: 'model', name: 'message_chat', input: {}, callId });
    append({ type: 'tool_result', source: 'tool', callId, ok: true, output: { forModel: 'Sent', display } });
    append({ text: 'Reply ' + id, origin: { kind: 'chat', name: 'Docs', chat } });
    if (id === 'one') append({ text: 'My follow-up' });
  }
  render(<Transcript events={events} workspaceId="s" extensions={[]} streamingText="" />);
  const fold = screen.getByRole('button', { name: 'Conversation with #Docs · 4 messages' });
  expect(fold.closest('.transcript__row')).not.toBeNull();
  expect(screen.getAllByTestId('chat-message')).toHaveLength(4);
  fireEvent.click(fold);
  expect(screen.queryAllByTestId('chat-message')).toHaveLength(0);
  expect(screen.getByText('My follow-up')).toBeVisible();
  fireEvent.click(fold);
  expect(screen.getAllByTestId('chat-message')).toHaveLength(4);
});
