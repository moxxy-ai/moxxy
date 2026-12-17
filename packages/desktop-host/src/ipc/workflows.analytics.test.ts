/**
 * A workflow the person runs by hand counts as the `workflow_run` feature.
 * The REAL prefs and analytics files live in a temp `MOXXY_HOME`; the runner
 * pool stands in for the runner process this test does not spawn.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined } }));

import type { CommandBus } from '@moxxy/desktop-ipc-contract/bus';
import { assertDefined } from '@moxxy/sdk';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import type { RunnerPool } from '../runner-pool';
import { configureAnalytics } from '../telemetry/analytics';
import { updatePrivacy } from '../telemetry/privacy';
import { setActiveBus } from './shared';
import { registerWorkflowsHandlers } from './workflows';

type Handler = (...args: unknown[]) => Promise<unknown>;

let home: string;
let originalHome: string | undefined;
const handlers = new Map<string, Handler>();

function poolRunning(run: (name: string) => Promise<unknown>): RunnerPool {
  const remote = { workflows: { run } };
  return {
    activeWorkspaceId: () => 'ws',
    get: (id: string) => (id === 'ws' ? { remote: () => remote } : null),
    list: () => [],
  } as unknown as RunnerPool;
}

function featureEvents(): string[] {
  const state = JSON.parse(readFileSync(path.join(home, 'desktop', 'analytics.json'), 'utf8')) as {
    queue: Array<{ feature?: string }>;
  };
  return state.queue.flatMap((event) => (event.feature ? [event.feature] : []));
}

beforeEach(async () => {
  home = mkdtempSync(path.join(os.tmpdir(), 'workflows-analytics-'));
  originalHome = process.env.MOXXY_HOME;
  process.env.MOXXY_HOME = home;
  handlers.clear();
  setActiveBus({ handle: (channel: string, fn: Handler) => handlers.set(channel, fn) } as unknown as CommandBus);
  configureAnalytics({ endpoint: 'http://127.0.0.1:9/v1/events', appVersion: '0.54.1', platform: 'darwin', arch: 'arm64', autoFlush: false });
  await updatePrivacy({ basicAnalytics: true, featureUsage: true });
});

afterEach(() => {
  configureAnalytics(null);
  if (originalHome === undefined) delete process.env.MOXXY_HOME;
  else process.env.MOXXY_HOME = originalHome;
  removeDirSync(home);
});

describe('workflows.run', () => {
  it('counts a workflow run by hand', async () => {
    registerWorkflowsHandlers(poolRunning(async () => ({ runId: 'r1' })));
    const run = handlers.get('workflows.run');
    assertDefined(run, 'workflows.run handler');

    await run({ name: 'daily-report' });

    expect(featureEvents()).toEqual(['workflow_run']);
  });

  it('does not count a run that could not start', async () => {
    registerWorkflowsHandlers(
      poolRunning(async () => {
        throw new Error('no such workflow');
      }),
    );
    const run = handlers.get('workflows.run');
    assertDefined(run, 'workflows.run handler');

    await expect(run({ name: 'missing' })).rejects.toThrow('no such workflow');

    expect(featureEvents()).toEqual([]);
  });
});
