import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';

import { encodeStandbyAssignment, readStandbyAssignment, type StandbyAssignment } from './standby.js';

const chat: StandbyAssignment = {
  cwd: '/work/zażółć\u2028folder',
  env: { MOXXY_RUNNER_SOCKET: '/tmp/a.sock', MOXXY_SESSION_ID: 'chat-1' },
};

describe('standby assignment', () => {
  it('arrives whole however the stream cuts it, also with a line separator in a folder name', async () => {
    const input = new PassThrough();
    const read = readStandbyAssignment(input);
    const bytes = Buffer.from(encodeStandbyAssignment(chat));
    for (const byte of bytes) input.write(Buffer.from([byte]));

    expect(await read).toEqual(chat);
  });

  it('is null when the app goes away without naming a chat', async () => {
    const input = new PassThrough();
    const read = readStandbyAssignment(input);
    input.end();

    expect(await read).toBeNull();
  });

  it('is null when the stream breaks', async () => {
    const input = new PassThrough();
    const read = readStandbyAssignment(input);
    input.destroy(new Error('EPIPE'));

    expect(await read).toBeNull();
  });

  it('refuses a message that is not an assignment', async () => {
    for (const line of ['nonsense', '{}', JSON.stringify({ ...chat, env: { ...chat.env, NODE_OPTIONS: '--import x' } })]) {
      const input = new PassThrough();
      const read = readStandbyAssignment(input);
      input.write(`${line}\n`);
      await expect(read).rejects.toThrow();
    }
  });
});
