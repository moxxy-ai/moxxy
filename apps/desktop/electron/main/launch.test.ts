/**
 * The order of a launch: the chat's runner starts beside the window, not after
 * it, and only once it can be told where the browser bridge listens.
 */
import { describe, expect, it } from 'vitest';
import { launch, type LaunchSteps } from './launch.js';

/** Steps that write down when they begin and end; each finishes when told to. */
function recorded(over: Partial<LaunchSteps> = {}) {
  const log: string[] = [];
  const release = new Map<string, () => void>();
  const step = (name: string) => async (): Promise<void> => {
    log.push(`${name} begins`);
    await new Promise<void>((resolve) => release.set(name, resolve));
    log.push(`${name} ends`);
  };
  const steps: LaunchSteps = {
    publishBrowserBridge: step('bridge'),
    openWindow: step('window'),
    startFirstRunner: step('runner'),
    startChannels: step('channels'),
    ...over,
  };
  const finish = async (name: string): Promise<void> => {
    release.get(name)?.();
    await settled();
  };
  return { steps, log, finish };
}

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('launch', () => {
  it('starts the runner while the window is still loading', async () => {
    const { steps, log, finish } = recorded();
    void launch(steps);
    await finish('bridge');
    expect(log).toEqual(['bridge begins', 'bridge ends', 'window begins', 'runner begins']);
  });

  it('starts no runner before the browser bridge has an address', async () => {
    const { steps, log } = recorded();
    void launch(steps);
    await settled();
    expect(log).toEqual(['bridge begins']);
  });

  it('is done when the window is up, however long the runner takes', async () => {
    const { steps, finish } = recorded();
    let done = false;
    void launch(steps).then(() => {
      done = true;
    });
    await finish('bridge');
    expect(done).toBe(false);
    await finish('window');
    expect(done).toBe(true);
  });

  it('starts the channels after the first runner, which put the plugins in place', async () => {
    const { steps, log, finish } = recorded();
    void launch(steps);
    await finish('bridge');
    await finish('window');
    expect(log).not.toContain('channels begins');
    await finish('runner');
    expect(log).toContain('channels begins');
  });

  it('opens the window and the channels when the runner cannot start', async () => {
    const { steps, log, finish } = recorded({ startFirstRunner: () => Promise.reject(new Error('no runner')) });
    const opened = launch(steps);
    await finish('bridge');
    await finish('window');
    await expect(opened).resolves.toBeUndefined();
    expect(log).toContain('channels begins');
  });

  it('starts no agent while the installed app is behind', async () => {
    const { steps, log, finish } = recorded();
    void launch({ ...steps, startsAgents: false });
    await finish('bridge');
    await finish('window');
    expect(log).toEqual(['bridge begins', 'bridge ends', 'window begins', 'window ends']);
  });
});
