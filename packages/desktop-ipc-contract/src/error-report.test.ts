import { describe, expect, it } from 'vitest';
import { MAX_ERROR_REPORT_FRAMES, parseErrorReport, type ErrorReport } from './error-report.js';

const base: ErrorReport = {
  id: '6f1c2a52-6f1e-4d5c-9a43-0c2f0f3c2a11',
  kind: 'error',
  errorType: 'TypeError',
  process: 'renderer',
  appVersion: '0.54.1',
  platform: 'darwin',
  arch: 'arm64',
  environment: 'production',
  occurredAt: '2026-12-18T10:00:00.000Z',
  frames: [{ file: 'app:///dist/assets/index-3f2a.js', function: 'ChatView', line: 12, column: 4031 }],
};

describe('the error report contract', () => {
  it('accepts a report made only of the agreed fields', () => {
    expect(parseErrorReport(base).ok).toBe(true);
    expect(parseErrorReport({ ...base, kind: 'crash', errorType: 'render-process-gone', errorCode: 'oom', frames: [] }).ok).toBe(true);
  });

  it('has no field for the error message, so the text of an error never leaves', () => {
    expect(parseErrorReport({ ...base, message: 'secret prompt text' }).ok).toBe(false);
    expect(parseErrorReport({ ...base, value: 'secret prompt text' }).ok).toBe(false);
  });

  it('rejects any other field, so an analytics id, an address or a user cannot ride along', () => {
    for (const extra of [{ installId: base.id }, { user: { ip_address: '1.2.3.4' } }, { email: 'a@b.c' }, { tags: {} }]) {
      expect(parseErrorReport({ ...base, ...extra }).ok, JSON.stringify(extra)).toBe(false);
    }
    expect(parseErrorReport({ ...base, frames: [{ ...base.frames[0], vars: { a: 1 } }] }).ok).toBe(false);
  });

  it('takes frames only from Moxxy code, never a path on the computer', () => {
    for (const file of [
      '/Users/test-user/projects/secret.ts',
      'C:\\Users\\test-user\\app.js',
      'file:///Users/test-user/app.js',
      'http://127.0.0.1:5173/assets/index.js',
      'node:internal/process/task_queues',
      'app:///dist/../../Users/test-user/x.js',
    ]) {
      expect(parseErrorReport({ ...base, frames: [{ file, line: 1 }] }).ok, file).toBe(false);
    }
    expect(parseErrorReport({ ...base, frames: [{ file: 'app:///dist-electron/main/index.js', line: 1 }] }).ok).toBe(true);
  });

  it('keeps the error type and code to short names, not free text', () => {
    expect(parseErrorReport({ ...base, errorType: 'Error: could not read /Users/test-user/a.txt' }).ok).toBe(false);
    expect(parseErrorReport({ ...base, errorCode: 'ENOENT' }).ok).toBe(true);
    expect(parseErrorReport({ ...base, errorCode: 'no such file /Users/test-user' }).ok).toBe(false);
    expect(parseErrorReport({ ...base, frames: [{ file: base.frames[0]!.file, function: 'fn("secret")', line: 1 }] }).ok).toBe(false);
  });

  it('caps the frames and takes only known processes, systems and environments', () => {
    const frames = Array.from({ length: MAX_ERROR_REPORT_FRAMES + 1 }, () => base.frames[0]!);
    expect(parseErrorReport({ ...base, frames }).ok).toBe(false);
    expect(parseErrorReport({ ...base, process: 'plugin' }).ok).toBe(false);
    expect(parseErrorReport({ ...base, platform: 'freebsd' }).ok).toBe(false);
    expect(parseErrorReport({ ...base, environment: 'staging' }).ok).toBe(false);
    expect(parseErrorReport({ ...base, id: 'not-a-uuid' }).ok).toBe(false);
  });
});

it('accepts build and frame debug IDs only as UUIDs, including reports saved before an update', () => {
  const valid = { ...base, buildId: base.id, frames: [{ ...base.frames[0], debugId: base.id }] };
  expect(parseErrorReport(valid).ok).toBe(true);
  expect(parseErrorReport({ ...valid, buildId: 'private' }).ok).toBe(false);
  expect(parseErrorReport({ ...valid, frames: [{ ...base.frames[0], debugId: 'private' }] }).ok).toBe(false);
});
