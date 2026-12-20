/**
 * Error reports over the REAL prefs and crash file in a temp `MOXXY_HOME`,
 * sending to a REAL local HTTP server that stands in for the telemetry relay
 * (the one external boundary).
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { updatePrefs } from '../prefs';
import {
  captureError,
  configureErrorReports,
  dismissPendingCrash,
  pendingCrashForReview,
  recordCrash,
  recordUncaughtError,
  sendPendingCrash,
  sendReport,
} from './error-reports';
import { updatePrivacy } from './privacy';

let home: string;
let originalHome: string | undefined;
let server: Server;
let events: Array<Record<string, unknown>>;
let status: number;
let endpoint: string;

const crashFile = (): string => path.join(home, 'desktop', 'crash-report.json');
const bundleRoot = '/Applications/MoxxyAI Workspaces.app/Contents/Resources/app.asar';
const stack = `TypeError: the secret text of a chat\n    at ChatView (http://127.0.0.1:5000/assets/index.js:12:40)`;

function configure(withRelay = true): void {
  configureErrorReports({
    endpoint: withRelay ? endpoint : '',
    appVersion: '0.54.1',
    platform: 'darwin',
    arch: 'arm64',
    environment: 'development',
    bundleRoot,
  });
}

beforeEach(async () => {
  home = mkdtempSync(path.join(os.tmpdir(), 'error-reports-'));
  originalHome = process.env.MOXXY_HOME;
  process.env.MOXXY_HOME = home;
  events = [];
  status = 202;
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      if (status < 300) events.push(JSON.parse(body) as Record<string, unknown>);
      res.writeHead(status).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/errors`;
  configure();
});

afterEach(async () => {
  configureErrorReports(null);
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (originalHome === undefined) delete process.env.MOXXY_HOME;
  else process.env.MOXXY_HOME = originalHome;
  removeDirSync(home);
});

describe('with analytics off', () => {
  it('shows the report without sending it, and sends it only when the person confirms', async () => {
    const captured = await captureError({ name: 'TypeError', stack }, 'renderer');

    expect(captured).toMatchObject({ autoSent: false, canSend: true });
    expect(captured.report?.frames).toEqual([{ file: 'app:///dist/assets/index.js', function: 'ChatView', line: 12, column: 40 }]);
    expect(events).toEqual([]);

    expect(await sendReport(captured.report!)).toBe('sent');
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain('secret');
  });

  it('keeps a crash for the person to review after a restart, until sent or dismissed', async () => {
    recordCrash({ errorType: 'render-process-gone', reason: 'oom' }, 'renderer');

    await sendPendingCrash();
    expect(events).toEqual([]);
    const pending = pendingCrashForReview();
    expect(pending).toMatchObject({ kind: 'crash', errorType: 'render-process-gone', errorCode: 'oom' });

    expect(await sendReport(pending!)).toBe('sent');
    expect(pendingCrashForReview()).toBeNull();

    recordUncaughtError({ name: 'RangeError', stack }, 'main');
    expect(pendingCrashForReview()).toMatchObject({ errorType: 'RangeError', process: 'main' });
    await dismissPendingCrash();
    expect(pendingCrashForReview()).toBeNull();
    expect(existsSync(crashFile())).toBe(false);
  });
});

describe('with the essential data on', () => {
  beforeEach(async () => {
    await updatePrivacy({ basicAnalytics: true });
  });

  it('sends a caught error by itself', async () => {
    const captured = await captureError({ name: 'TypeError', stack }, 'renderer');
    expect(captured.autoSent).toBe(true);
    expect(events).toHaveLength(1);
  });

  it('sends the crash from the last run at the next start, and keeps it when that fails', async () => {
    recordCrash({ errorType: 'render-process-gone', reason: 'crashed' }, 'renderer');
    expect(pendingCrashForReview()).toBeNull();

    status = 503;
    await sendPendingCrash();
    expect(existsSync(crashFile())).toBe(true);

    status = 202;
    await sendPendingCrash();
    expect(events).toHaveLength(1);
    expect(existsSync(crashFile())).toBe(false);
  });
});

describe('a failed report', () => {
  it('can be sent again under the same id', async () => {
    const { report } = await captureError({ name: 'TypeError', stack }, 'renderer');
    status = 500;
    expect(await sendReport(report!)).toBe('failed');
    status = 202;
    expect(await sendReport(report!)).toBe('sent');
    expect(events.map((event) => event.id)).toEqual([report!.id]);
  });
});

describe('edge cases', () => {
  it('cannot send from a build without an error-report address, even with analytics on', async () => {
    configure(false);
    await updatePrefs({ analyticsBasic: true });
    const captured = await captureError({ name: 'TypeError', stack }, 'renderer');
    expect(captured).toMatchObject({ autoSent: false, canSend: false });
    expect(await sendReport(captured.report!)).toBe('unavailable');
  });

  it('ignores a crash file that does not fit the contract', () => {
    recordCrash({ errorType: 'render-process-gone', reason: 'oom' }, 'renderer');
    writeFileSync(crashFile(), JSON.stringify({ kind: 'crash', message: 'secret' }));
    expect(pendingCrashForReview()).toBeNull();
  });

  it('never throws on what an error gives it', async () => {
    const captured = await captureError({ name: 42, stack: { not: 'a string' } } as never, 'renderer');
    expect(captured.report).toMatchObject({ errorType: 'Error', frames: [] });
  });
});
