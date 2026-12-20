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

it('allows a short reviewed note only on a manual report and rejects private context', () => {
  const state = { view: 'chat', workspaceCount: 0, connected: false };
  const crumb = { action: 'workspace_delete', ageMs: 200 };
  const diagnostic = { version: 2, state, steps: [crumb], category: 'application' };
  const feedback = { area: 'chat', symptom: 'unresponsive', note: 'Nothing happened' };
  const manual = { ...base, diagnostic, feedback, kind: 'manual' };
  expect(parseErrorReport(manual).ok).toBe(true);
  for (const extra of [
    { kind: 'error' }, { feedback: { ...feedback, note: 'x'.repeat(501) } },
    { feedback: { ...feedback, note: 'a@example.com' } },
    { diagnostic: { ...diagnostic, state: { ...state, title: 'secret' } } },
    { diagnostic: { ...diagnostic, steps: [{ ...crumb, action: 'user_tool' }] } },
    { diagnostic: { ...diagnostic, steps: Array(51).fill(crumb) } },
    { diagnostic: { ...diagnostic, steps: [{ ...crumb, ageMs: 300001 }] } },
  ]) expect(parseErrorReport({ ...manual, ...extra }).ok).toBe(false);
});

it('rejects unknown code and exception fields in contextual reports and masks paths', async () => {
  const { maskNote } = await import('./diagnostic.js');
  const current = { ...base, diagnostic:{version:2,category:'application',state:{view:'chat'},steps:[]} };
  expect(parseErrorReport({...current,errorType:'PrivateWorkspace'}).ok).toBe(false);
  expect(parseErrorReport({...current,errorCode:'private_workspace'}).ok).toBe(false);
  expect(parseErrorReport({...current,errorCode:'RUNNER_NOT_CONNECTED'}).ok).toBe(true);
  for (const note of ['file /opt/private/app','~/private/notes','\\\\private\\share', 'open ./private/secret', 'token: private']) {
    expect(maskNote(note)).not.toContain('private');
  }
});

it('enforces the same closed type and code rules for older reports without diagnostic context', () => {
  expect(parseErrorReport({ ...base, errorType: 'PrivateWorkspace' }).ok).toBe(false);
  expect(parseErrorReport({ ...base, errorCode: 'private_workspace' }).ok).toBe(false);
  expect(parseErrorReport({ ...base, errorType: 'TypeError', errorCode: 'E_CHAT' }).ok).toBe(true);
});

it('masks common contact details and labeled credentials before a manual review', async () => {
  const { maskNote } = await import('./diagnostic.js');
  for (const note of ['Local host 192.0.2.24', 'Phone +48 000 111 222', 'hasło: example-private',
    'client_secret = example-private', 'api key: example-private', 'Authorization: Basic ZXhhbXBsZQ==']) {
    const safe = maskNote(note);
    expect(safe).toContain('[redacted]');
    expect(safe).not.toMatch(/192\.0|000 111|example-private|ZXhh/);
    expect(maskNote(safe)).toBe(safe);
  }
  expect(maskNote('The app stopped after 3 tries')).toBe('The app stopped after 3 tries');
  expect(maskNote('Basic analytics is off')).toBe('Basic analytics is off');
});

it('accepts bounded failure details and excludes arguments, paths and log lines', () => {
  const accepts = (failure: unknown) => parseErrorReport({
    ...base, diagnostic: { version: 2, category: 'application', state: { view: 'chat' }, steps: [], failure },
  }).ok;
  const tool = { source: 'tool', cause: 'invalid_input', operation: 'run', rule: 'type',
    field: 'command', expected: 'string', received: 'number' };
  const crash = { source: 'renderer', cause: 'crashed', exitCode: -1073741819, phase: 'ready' };
  for (const valid of [tool, crash, { ...crash, exitCode: 3221225477 },
    { source: 'runner', cause: 'signal', signal: 'SIGKILL', phase: 'connected' },
    { source: 'connection', cause: 'no_workspace' }]) expect(accepts(valid)).toBe(true);
  for (const invalid of [{ ...tool, command: 'secret' }, { ...tool, field: 'private' },
    { ...tool, received: 'private' }, { ...crash, exitCode: 4294967296 },
    { ...crash, exitCode: 1.5 }, { ...crash, stderr: 'private' },
    { source: 'runner', cause: 'signal', signal: 'private', phase: 'connected' },
    { source: 'connection', cause: 'private' }]) expect(accepts(invalid)).toBe(false);
});
