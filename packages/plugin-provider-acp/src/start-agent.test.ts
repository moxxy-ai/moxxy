import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { startAcpAgent, type AcpConnection } from './start-agent.js';

/** An agent that answers `initialize` with an error, as one that wants something first does. */
function refusingAgent() {
  const closed: number[] = [];
  let starts = 0;
  const start = async (): Promise<AcpConnection> => {
    const start = (starts += 1);
    const readable = new PassThrough();
    const writable = new PassThrough();
    writable.once('data', () => readable.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'Sign in first.' } })}\n`));
    return { readable, writable, close: () => closed.push(start) };
  };
  return { start, closed, starts: () => starts };
}

describe('startAcpAgent', () => {
  it('takes an answer for an answer: an agent that refuses is not started again', async () => {
    const agent = refusingAgent();

    await expect(startAcpAgent(agent.start, { cwd: '/work/app' })).rejects.toThrow('Sign in first.');

    expect(agent.starts()).toBe(1);
    expect(agent.closed).toEqual([1]);
  });
});
