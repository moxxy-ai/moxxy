/**
 * privacy.* handler tests over the REAL prefs file and analytics state in a
 * temp `MOXXY_HOME`. Only the Electron IPC bus is stood in.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined } }));

import type { CommandBus } from '@moxxy/desktop-ipc-contract/bus';
import { PRIVACY_NOTICE_VERSION, type PrivacyChoices } from '@moxxy/desktop-ipc-contract';
import { assertDefined } from '@moxxy/sdk';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { registerPrivacyHandlers } from './privacy';
import { setActiveBus } from './shared';
import { readPrefs } from '../prefs';

type Handler = (...args: unknown[]) => Promise<unknown>;

let home: string;
let originalHome: string | undefined;
const handlers = new Map<string, Handler>();

beforeEach(() => {
  home = mkdtempSync(path.join(os.tmpdir(), 'privacy-ipc-'));
  originalHome = process.env.MOXXY_HOME;
  process.env.MOXXY_HOME = home;
  handlers.clear();
  setActiveBus({ handle: (channel: string, fn: Handler) => handlers.set(channel, fn) } as unknown as CommandBus);
  registerPrivacyHandlers();
});

afterEach(() => {
  if (originalHome === undefined) delete process.env.MOXXY_HOME;
  else process.env.MOXXY_HOME = originalHome;
  removeDirSync(home);
});

function invoke(channel: string, arg?: unknown): Promise<PrivacyChoices> {
  const handler = handlers.get(channel);
  assertDefined(handler, `handler for ${channel}`);
  return handler(arg) as Promise<PrivacyChoices>;
}

const prefsFile = (): string => path.join(home, 'desktop', 'prefs.json');
const analyticsFile = (): string => path.join(home, 'desktop', 'analytics.json');

function writePrefsFile(json: unknown): void {
  mkdirSync(path.dirname(prefsFile()), { recursive: true });
  writeFileSync(prefsFile(), JSON.stringify(json));
}

function installId(): string {
  return (JSON.parse(readFileSync(analyticsFile(), 'utf8')) as { installId: string }).installId;
}

describe('privacy.read', () => {
  it('keeps both kinds of analytics off on a fresh installation and asks the question', async () => {
    expect(await invoke('privacy.read')).toEqual({ basicAnalytics: false, featureUsage: false, errorDiagnostics: false, noticeAnswered: false });
    expect(existsSync(analyticsFile())).toBe(false);
  });

  it('keeps analytics off after an update from a version without the choice, and asks the question', async () => {
    writePrefsFile({ version: 1, onboardingComplete: true, theme: 'dark' });

    expect(await invoke('privacy.read')).toEqual({ basicAnalytics: false, featureUsage: false, errorDiagnostics: false, noticeAnswered: false });
  });

  it('asks again when the notice changed since it was answered', async () => {
    writePrefsFile({ version: 1, analyticsBasic: false, privacyNoticeVersion: PRIVACY_NOTICE_VERSION - 1 });

    expect((await invoke('privacy.read')).noticeAnswered).toBe(false);
  });
});

describe('privacy.update', () => {
  it('turns basic analytics on, starting a measurement period with a random installation id', async () => {
    const choices = await invoke('privacy.update', { basicAnalytics: true });

    expect(choices).toMatchObject({ basicAnalytics: true, featureUsage: false });
    expect(readPrefs().analyticsBasic).toBe(true);
    expect(installId()).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('refuses feature usage while basic analytics is off', async () => {
    const choices = await invoke('privacy.update', { featureUsage: true });

    expect(choices).toMatchObject({ basicAnalytics: false, featureUsage: false });
    expect(readPrefs().analyticsFeatures).toBe(false);
  });

  it('keeps the two choices independent while basic analytics is on', async () => {
    await invoke('privacy.update', { basicAnalytics: true });
    expect(await invoke('privacy.update', { featureUsage: true })).toMatchObject({ basicAnalytics: true, featureUsage: true });
    expect(await invoke('privacy.update', { featureUsage: false })).toMatchObject({ basicAnalytics: true, featureUsage: false });
  });

  it('turning basic analytics off turns both off and removes the local id and queue', async () => {
    await invoke('privacy.update', { basicAnalytics: true });
    await invoke('privacy.update', { featureUsage: true });

    const choices = await invoke('privacy.update', { basicAnalytics: false });

    expect(choices).toMatchObject({ basicAnalytics: false, featureUsage: false });
    expect(readPrefs()).toMatchObject({ analyticsBasic: false, analyticsFeatures: false });
    expect(existsSync(analyticsFile())).toBe(false);
  });

  it('turning it on again starts a new period with a new id', async () => {
    await invoke('privacy.update', { basicAnalytics: true });
    const first = installId();
    await invoke('privacy.update', { basicAnalytics: false });
    await invoke('privacy.update', { basicAnalytics: true });

    expect(installId()).not.toBe(first);
  });

  it('keeps the id when basic analytics is set on again while already on', async () => {
    await invoke('privacy.update', { basicAnalytics: true });
    const first = installId();
    await invoke('privacy.update', { basicAnalytics: true, featureUsage: true });

    expect(installId()).toBe(first);
  });
});

describe('privacy.answerNotice', () => {
  it('records the answer once and keeps analytics off for "continue without"', async () => {
    const choices = await invoke('privacy.answerNotice', { basicAnalytics: false });

    expect(choices).toEqual({ basicAnalytics: false, featureUsage: false, errorDiagnostics: false, noticeAnswered: true });
    expect(readPrefs().privacyNoticeVersion).toBe(PRIVACY_NOTICE_VERSION);
    expect(existsSync(analyticsFile())).toBe(false);
  });

  it('turns basic analytics on from the notice and records the answer', async () => {
    const choices = await invoke('privacy.answerNotice', { basicAnalytics: true });

    expect(choices).toEqual({ basicAnalytics: true, featureUsage: false, errorDiagnostics: false, noticeAnswered: true });
    expect(installId()).toMatch(/^[0-9a-f-]{36}$/);
  });
});

it.each([[false,false],[false,true],[true,false],[true,true]])('never carries an old consent into a broader notice, including a partial settings update (%s, %s)', async (analyticsBasic,analyticsFeatures) => {
  writePrefsFile({ version: 1, analyticsBasic, analyticsFeatures, privacyNoticeVersion: 1 });
  expect(await invoke('privacy.read')).toEqual({
    basicAnalytics: false, featureUsage: false, errorDiagnostics: false, noticeAnswered: false,
  });
  expect(await invoke('privacy.update', { errorDiagnostics: true })).toEqual({
    basicAnalytics: false, featureUsage: false, errorDiagnostics: true, noticeAnswered: true,
  });
  expect(await invoke('privacy.update', { basicAnalytics: false })).toMatchObject({ errorDiagnostics: true });
});
