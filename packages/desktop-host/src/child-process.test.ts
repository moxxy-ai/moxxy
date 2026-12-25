import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { terminateChild } from './child-process';

/** A process that does not end by itself, whatever it is sent. */
function stubbornChild(): { proc: ChildProcess; signals: string[] } {
  const signals: string[] = [];
  const proc = Object.assign(new EventEmitter(), {
    pid: 4242,
    exitCode: null,
    signalCode: null,
    kill: (signal: string) => signals.push(signal) > 0,
  });
  return { proc: proc as unknown as ChildProcess, signals };
}

describe('terminateChild', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits until a process it had to kill is gone', async () => {
    const { proc, signals } = stubbornChild();
    const ended = vi.fn();
    void terminateChild(proc).then(ended);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(signals).toEqual(['SIGTERM', 'SIGKILL']);
    expect(ended).not.toHaveBeenCalled();

    proc.emit('exit', null, 'SIGKILL');
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).toHaveBeenCalled();
  });

  it('does not wait forever for one the system cannot end', async () => {
    const ended = vi.fn();
    void terminateChild(stubbornChild().proc).then(ended);

    await vi.advanceTimersByTimeAsync(3_000);
    expect(ended).toHaveBeenCalled();
  });
});
