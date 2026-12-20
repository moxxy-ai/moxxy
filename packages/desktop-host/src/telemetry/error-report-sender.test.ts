/**
 * Sending a report to a REAL local HTTP server that stands in for the
 * telemetry relay (the one external boundary). The relay, not the app, talks
 * to GlitchTip, so the address GlitchTip records is never the person's.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ErrorReport } from '@moxxy/desktop-ipc-contract/error-report';
import { sendErrorReport } from './error-report-sender';

interface Received {
  readonly url: string;
  readonly contentType: string | undefined;
  readonly body: unknown;
}

let server: Server;
let received: Received[];
let status: number;
let endpoint: string;

beforeEach(async () => {
  received = [];
  status = 202;
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      received.push({ url: req.url ?? '', contentType: req.headers['content-type'], body: JSON.parse(body) as unknown });
      res.writeHead(status).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/errors`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const report: ErrorReport = {
  id: '6f1c2a52-6f1e-4d5c-9a43-0c2f0f3c2a11',
  kind: 'error',
  errorType: 'TypeError',
  process: 'renderer',
  appVersion: '0.54.1',
  platform: 'darwin',
  arch: 'arm64',
  environment: 'development',
  occurredAt: '2026-12-18T10:00:00.000Z',
  frames: [{ file: 'app:///dist/assets/index-3f2a.js', function: 'ChatView', line: 12, column: 4031 }],
};

describe('sendErrorReport', () => {
  it('posts exactly the report to the relay', async () => {
    expect(await sendErrorReport(report, { endpoint })).toBe('sent');

    expect(received).toEqual([{ url: '/v1/errors', contentType: 'application/json', body: report }]);
  });

  it('says it failed when the relay refuses or cannot be reached', async () => {
    status = 502;
    expect(await sendErrorReport(report, { endpoint })).toBe('failed');
    expect(await sendErrorReport(report, { endpoint: 'http://127.0.0.1:1/v1/errors' })).toBe('failed');
  });

  it('sends nothing for a report outside the contract or without a relay', async () => {
    const leaking = { ...report, message: 'secret' } as unknown as ErrorReport;
    expect(await sendErrorReport(leaking, { endpoint })).toBe('invalid');
    expect(await sendErrorReport(report, { endpoint: '' })).toBe('unavailable');
    expect(received).toHaveLength(0);
  });
});
