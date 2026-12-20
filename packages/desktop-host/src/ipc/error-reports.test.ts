/**
 * errorReport.* handler tests over the REAL prefs and crash file in a temp
 * `MOXXY_HOME`, sending to a REAL local HTTP server standing in for the telemetry relay.
 * Only the Electron IPC bus is stood in.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined } }));

import type { CommandBus } from '@moxxy/desktop-ipc-contract/bus';
import type { CapturedError, ErrorReport } from '@moxxy/desktop-ipc-contract';
import { assertDefined } from '@moxxy/sdk';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { configureErrorReports, recordCrash } from '../telemetry/error-reports';
import { registerErrorReportHandlers } from './error-reports';
import { setActiveBus } from './shared';

type Handler = (...args: unknown[]) => Promise<unknown>;

let home: string;
let originalHome: string | undefined;
let server: Server;
let received: number;
const handlers = new Map<string, Handler>();

beforeEach(async () => {
  home = mkdtempSync(path.join(os.tmpdir(), 'error-report-ipc-'));
  originalHome = process.env.MOXXY_HOME;
  process.env.MOXXY_HOME = home;
  received = 0;
  server = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      received += 1;
      res.writeHead(202).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  configureErrorReports({
    endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/errors`,
    appVersion: '0.54.1',
    platform: 'darwin',
    arch: 'arm64',
    environment: 'development',
    bundleRoot: '/app',
  });
  handlers.clear();
  setActiveBus({ handle: (channel: string, fn: Handler) => handlers.set(channel, fn) } as unknown as CommandBus);
  registerErrorReportHandlers();
});

afterEach(async () => {
  configureErrorReports(null);
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (originalHome === undefined) delete process.env.MOXXY_HOME;
  else process.env.MOXXY_HOME = originalHome;
  removeDirSync(home);
});

function invoke<T>(channel: string, arg?: unknown): Promise<T> {
  const handler = handlers.get(channel);
  assertDefined(handler, `handler for ${channel}`);
  return handler(arg) as Promise<T>;
}

describe('errorReport.*', () => {
  it('captures a window error as a report and sends it on confirmation', async () => {
    const captured = await invoke<CapturedError>('errorReport.capture', {
      process: 'renderer',
      error: { name: 'TypeError', stack: 'TypeError: secret\n    at f (http://127.0.0.1:9/assets/a.js:1:2)' },
    });
    expect(captured.report?.frames).toEqual([{ file: 'app:///dist/assets/a.js', function: 'f', line: 1, column: 2 }]);
    expect(received).toBe(0);

    expect(await invoke('errorReport.send', { report: captured.report })).toBe('sent');
    expect(received).toBe(1);
  });

  it('lists the crash from the last run and forgets it when dismissed', async () => {
    recordCrash({ errorType: 'render-process-gone', reason: 'oom' }, 'renderer');
    expect(await invoke<ErrorReport | null>('errorReport.pendingCrash')).toMatchObject({ errorCode: 'oom' });

    await invoke('errorReport.dismissCrash');
    expect(await invoke('errorReport.pendingCrash')).toBeNull();
    expect(existsSync(path.join(home, 'desktop', 'crash-report.json'))).toBe(false);
  });
});
