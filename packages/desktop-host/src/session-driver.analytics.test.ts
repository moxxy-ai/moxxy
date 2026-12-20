/**
 * Which turns count as a completed task. A REAL RunnerServer + RemoteSession
 * run the default mode; only the model provider (FakeProvider) and the
 * Electron window stand in for their external boundaries. The analytics
 * recorder writes its REAL queue in a temp `MOXXY_HOME`.
 */
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BrowserWindow } from 'electron';
import { Session, autoAllowResolver, silentLogger } from '@moxxy/core';
import { definePlugin, defineProvider } from '@moxxy/sdk';
import { FakeProvider, textReply, type ScriptedReply } from '@moxxy/testing';
import { defaultModePlugin } from '@moxxy/mode-default';
import { connectRemoteSession, platformSocket, startRunnerServer, type RemoteSession, type RunnerServer } from '@moxxy/runner';
import type { AnalyticsEvent } from '@moxxy/desktop-ipc-contract/telemetry';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { SessionDriver } from './session-driver';
import { configureAnalytics } from './telemetry/analytics';
import { updatePrivacy } from './telemetry/privacy';

let home: string;
let originalHome: string | undefined;
const servers: RunnerServer[] = [];
const remotes: RemoteSession[] = [];

beforeEach(async () => {
  home = mkdtempSync(path.join(os.tmpdir(), 'driver-analytics-'));
  originalHome = process.env.MOXXY_HOME;
  process.env.MOXXY_HOME = home;
  // Nothing is sent here: the relay URL only makes the recorder keep events.
  configureAnalytics({ endpoint: 'http://127.0.0.1:9/v1/events', appVersion: '0.54.1', platform: 'darwin', arch: 'arm64', autoFlush: false });
  await updatePrivacy({ basicAnalytics: true, featureUsage: true });
});

afterEach(async () => {
  configureAnalytics(null);
  await Promise.all(remotes.splice(0).map((remote) => remote.close()));
  await Promise.all(servers.splice(0).map((server) => server.close()));
  if (originalHome === undefined) delete process.env.MOXXY_HOME;
  else process.env.MOXXY_HOME = originalHome;
  removeDirSync(home);
});

function fakeWindow(): { win: BrowserWindow; sent: Array<{ channel: string; payload: unknown }> } {
  const sent: Array<{ channel: string; payload: unknown }> = [];
  const emitter = new EventEmitter();
  const win = {
    isDestroyed: () => false,
    webContents: { isDestroyed: () => false, send: (channel: string, payload: unknown) => sent.push({ channel, payload }) },
    once: (event: string, fn: () => void) => emitter.once(event, fn),
    removeListener: (event: string, fn: () => void) => emitter.removeListener(event, fn),
  };
  return { win: win as unknown as BrowserWindow, sent };
}

async function driverFor(script: ReadonlyArray<ScriptedReply>): Promise<{ driver: SessionDriver; sent: Array<{ channel: string; payload: unknown }> }> {
  const provider = new FakeProvider({ script: [...script] });
  const session = new Session({ cwd: process.cwd(), logger: silentLogger, permissionResolver: autoAllowResolver });
  session.pluginHost.registerStatic(
    definePlugin({
      name: 'driver-analytics-shim',
      providers: [defineProvider({ name: provider.name, models: [...provider.models], createClient: () => provider })],
    }),
  );
  session.pluginHost.registerStatic(defaultModePlugin);
  session.providers.setActive(provider.name);
  const name = `moxxy-analytics-${Math.random().toString(36).slice(2, 10)}`;
  const socketPath = platformSocket(name, path.join(os.tmpdir(), `${name}.sock`));
  servers.push(await startRunnerServer(session, { socketPath }));
  const remote = await connectRemoteSession({ socketPath, role: 'driver-analytics-test' });
  remotes.push(remote);
  const { win, sent } = fakeWindow();
  return { driver: new SessionDriver(remote, win, 'ws-analytics'), sent };
}

async function finished(sent: Array<{ channel: string }>, count = 1): Promise<void> {
  const deadline = Date.now() + 5000;
  while (sent.filter((frame) => frame.channel === 'runner.turn.complete').length < count) {
    if (Date.now() > deadline) throw new Error('turn did not finish');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  // The count is written after the frame; give the recorder its moment.
  await new Promise((resolve) => setTimeout(resolve, 50));
}

function queued(name: AnalyticsEvent['name']): AnalyticsEvent[] {
  const state = JSON.parse(readFileSync(path.join(home, 'desktop', 'analytics.json'), 'utf8')) as { queue: AnalyticsEvent[] };
  return state.queue.filter((event) => event.name === name);
}

describe('a completed task', () => {
  it('is counted once for a turn the person started that finished', async () => {
    const { driver, sent } = await driverFor([textReply('done')]);
    await driver.runTurn('do it');
    await finished(sent);

    expect(queued('desktop_task_completed')).toHaveLength(1);
    expect(queued('desktop_task')[0]?.data).toEqual({ outcome: 'success' });
    expect(queued('desktop_model')).toHaveLength(1);
    expect(queued('desktop_performance').map(e => e.data)).toContainEqual(expect.objectContaining({ metric: 'task' }));
    driver.dispose();
  });

  it('is not counted for a turn that failed', async () => {
    const { driver, sent } = await driverFor([]);
    await driver.runTurn('do it');
    await finished(sent);

    expect(queued('desktop_task_completed')).toHaveLength(0);
    expect(queued('desktop_task')[0]?.data).toEqual({ outcome: 'failure' });
    driver.dispose();
  });

  it('is not counted for a turn the person stopped', async () => {
    const { driver, sent } = await driverFor([textReply('done')]);
    const { turnId } = await driver.runTurn('do it');
    driver.abortTurn(turnId);
    await finished(sent);

    expect(queued('desktop_task_completed')).toHaveLength(0);
    expect(queued('desktop_task')[0]?.data).toEqual({ outcome: 'cancelled' });
    driver.dispose();
  });

  it('is not counted for background work the app runs itself', async () => {
    const { driver, sent } = await driverFor([textReply('done')]);
    await driver.runTurn('draft a skill', undefined, undefined, undefined, 'background');
    await finished(sent);

    expect(queued('desktop_task_completed')).toHaveLength(0);
    driver.dispose();
  });
});

describe('an attachment', () => {
  it('counts as the attachment feature when a prompt carries one', async () => {
    const { driver, sent } = await driverFor([textReply('seen')]);
    await driver.runTurn('look', undefined, undefined, [{ kind: 'image', content: 'AQID', mediaType: 'image/png', name: 'a.png' }]);
    await finished(sent);

    expect(queued('desktop_feature_used').map((event) => event.feature)).toEqual(['attachment']);
    driver.dispose();
  });
});
