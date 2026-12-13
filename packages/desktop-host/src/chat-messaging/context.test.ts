import { appendFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { testHome, useChatHome, workspace } from './chats.test-support';
import { chatContextMessages, verifyContexts } from './context';

useChatHome();

describe('quoting another chat', () => {
  it('only offers user text and final answers and verifies the quote again when sending', async () => {
    const { registry, ids } = await workspace(['Lead', 'Ops']);
    const [lead, ops] = ids as [string, string];
    const events = [
      { type: 'user_prompt', source: 'user', text: 'When?', attachments: [{ kind: 'text', content: 'private' }] },
      { type: 'assistant_message', source: 'model', content: 'internal', stopReason: 'tool_use' },
      { type: 'assistant_message', source: 'model', content: 'Friday.', stopReason: 'end_turn' },
      { type: 'user_prompt', source: 'user', text: 'scheduled', origin: { kind: 'schedule', name: 'job' } },
    ].map((event, i) => ({ id: 'e-' + i, ts: 1, sessionId: ops, seq: i + 1, turnId: 't', ...event }));
    await appendFile(path.join(testHome(), 'sessions', ops + '.jsonl'), events.map((e) => JSON.stringify(e) + '\n').join(''));
    expect(await chatContextMessages(registry, lead, ops)).toEqual([
      { id: 'e-2', turnId: 't', who: 'agent', text: 'Friday.' },
      { id: 'e-0', turnId: 't', who: 'person', text: 'When?' },
    ]);
    const quote = { sessionId: ops, name: 'Ops', turnId: 't', text: 'Friday.' };
    expect(await verifyContexts(registry, lead, [{ ...quote, name: 'Fake' }])).toEqual([quote]);
    await expect(verifyContexts(registry, lead, [{ ...quote, text: 'internal' }])).rejects.toThrow(/message/i);
    const other = await registry.create({ name: 'Other', cwd: path.join(testHome(), 'project') });
    await registry.moveSession(ops, other.id);
    await expect(chatContextMessages(registry, lead, ops)).rejects.toThrow(/workspace/i);
    await expect(verifyContexts(registry, lead, [quote])).rejects.toThrow(/workspace/i);
    await expect(chatContextMessages(registry, lead, lead)).rejects.toThrow(/workspace/i);
  });
});
