import { afterEach, expect, it } from 'vitest';
import { encodeIpcError } from '@moxxy/desktop-ipc-contract';
import { dispatch } from '@moxxy/desktop-ipc-contract/dispatch';
import { __resetToastsForTests, getToasts } from './toast-store';
import { notifySendRejection } from './send-rejection';

afterEach(__resetToastsForTests);

it('explains an oversized message rejected before the host handler runs', async () => {
  const result = await dispatch('session.runTurn', [{ workspaceId: 'test', prompt: 'x'.repeat(1_000_001) }],
    async () => { throw new Error('unexpected handler call'); });
  if (result.ok) throw new Error('Expected validation to fail');
  expect(result.error.code).toBe('invalid-payload');
  notifySendRejection(new Error(encodeIpcError(result.error)));
  expect(getToasts()).toMatchObject([{ title: 'Message not sent', body: 'Try a shorter message or fewer attachments.' }]);
});

it('shows a safe fallback for a broken bridge but never duplicates a reported failure', () => {
  notifySendRejection(new Error(encodeIpcError({ code: 'not-connected', message: 'not connected to a runner' })));
  expect(getToasts()).toHaveLength(0);
  notifySendRejection(new Error('private transport details'));
  expect(getToasts()).toMatchObject([{ title: 'Message not sent' }]);
  expect(JSON.stringify(getToasts())).not.toContain('private');
});
