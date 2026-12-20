/**
 * Error reports over the REAL prefs and crash file in a temp `MOXXY_HOME`,
 * sending to a REAL local HTTP server that stands in for the telemetry relay
 * (the one external boundary).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { updatePrefs } from '../prefs';
import {
  captureError,
  previewFeedback,
  recordDiagnosticStep,
  updateDiagnosticState,
  setRecording,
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

describe('with independent diagnostics on', () => {
  beforeEach(async () => {
    await updatePrivacy({ errorDiagnostics: true });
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

it('retains the crashed bundle’s debug IDs when reviewed after a hot update', async () => {
  const buildId = '820a3ac5-7386-472f-8115-c3975cbbb876';
  const debugId = '9c723c21-17f6-4b79-b92e-f5ab2544ed56';
  const root = path.join(home, 'bundle');
  const main = path.join(root, 'dist-electron', 'main');
  mkdirSync(main, { recursive: true });
  const index = path.join(main, 'debug-ids.json');
  writeFileSync(index, JSON.stringify({
    buildId,
    'app:///dist/assets/index.js': debugId,
  }));
  configureErrorReports({
    endpoint,
    bundleRoot: root,
    appVersion: '1.0.0',
    platform: 'linux',
    arch: 'x64',
    environment: 'development',
  });
  recordUncaughtError({ stack }, 'renderer');
  writeFileSync(index, 'invalid');
  configure();
  expect(pendingCrashForReview()).toMatchObject({
    buildId,
    frames: [{ file: 'app:///dist/assets/index.js', debugId, line: 12, column: 40 }],
  });
});

it('replaces a pending crash without truncating the previous file in place', () => {
  recordCrash({ errorType: 'RendererGone' }, 'renderer');
  const previous = path.join(home, 'previous.json');
  linkSync(crashFile(), previous);
  recordCrash({ errorType: 'RunnerGone' }, 'runner');
  expect(JSON.parse(readFileSync(previous, 'utf8')).process).toBe('renderer');
  expect(pendingCrashForReview()?.process).toBe('runner');
});

it('does not send reports under old or analytics-only consent', async () => {
  await updatePrefs({ privacyNoticeVersion: 1, analyticsBasic: true });
  await captureError({ stack }, 'renderer');
  await updatePrivacy({ basicAnalytics: true });
  await captureError({ stack }, 'renderer');
  expect(events).toEqual([]);
});

it('reconstructs the last workspace failure without the workspace name or chat', async () => {
  await updatePrivacy({ errorDiagnostics: true });
  recordDiagnosticStep('chat_delete');
  recordDiagnosticStep('workspace_delete');
  updateDiagnosticState({ view: 'chat', connected: false, workspaceCount: 0, hasWorkspace: false });
  recordDiagnosticStep('send');
  const error = { code: 'RUNNER_NOT_CONNECTED', message: 'private workspace name', stack };
  await captureError(error, 'main');
  await captureError(error, 'main');
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({
    diagnostic: { state: { view: 'chat', connected: false, workspaceCount: 0 },
      steps: [{ action: 'chat_delete' }, { action: 'workspace_delete' }, { action: 'send' }] },
  });
  expect(JSON.stringify(events)).not.toContain('private');
  await updatePrivacy({ errorDiagnostics: false });
  const after = previewFeedback({ area: 'chat', symptom: 'other' })?.diagnostic;
  expect(after?.steps).toEqual([]);
});

it('bounds one-off recording, redacts the note, and never automatically sends feedback', async () => {
  recordDiagnosticStep('workspace_switch');
  const input = { area: 'chat', symptom: 'missing', note: 'Lost a file at /Users/test-user/example' } as const;
  const history = () => previewFeedback(input)?.diagnostic;
  expect(history()?.steps).toEqual([]);
  setRecording(true);
  for (let n = 0; n < 60; n++) recordDiagnosticStep('send');
  const preview = previewFeedback(input);
  const { diagnostic, feedback } = preview ?? {};
  expect(diagnostic?.steps).toHaveLength(50);
  expect(feedback?.note).toBe('Lost a file at [redacted]');
  expect(events).toEqual([]);
  if (!preview) throw new Error('preview missing');
  expect(await sendReport(preview)).toBe('sent');
  expect(events).toEqual([preview]);
  expect(history()?.steps).toEqual([]);
});

it('revocation removes saved diagnostics and old reports cannot be uploaded under a new consent', async () => {
  recordCrash({ errorType: 'RendererGone' }, 'renderer');
  await updatePrivacy({ errorDiagnostics: true });
  await sendPendingCrash();
  expect(events).toEqual([]);
  recordCrash({ errorType: 'RunnerGone' }, 'runner');
  await updatePrivacy({ errorDiagnostics: false });
  expect(existsSync(crashFile())).toBe(false);
});

it('reports handled IPC failures with state, never arguments or cancellations', async () => {
  const { observe, instrument } = await import('./observe');
  const { IpcError } = await import('@moxxy/desktop-ipc-contract/dispatch');
  await updatePrivacy({errorDiagnostics:true});
  await observe({kind:'state', connected:false,workspaceCount:0,hasWorkspace:false,streaming:false,hasAttachments:false});
  for (const error of [new Error('cancelled'), new IpcError('not-connected','private')]) {
    if (error.message==='cancelled') error.name='AbortError';
    await expect(instrument('session.runTurn', {prompt:'private'}, async () => { throw error; })).rejects.toBe(error);
  }
  await vi.waitFor(() => expect(events).toHaveLength(1));
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({errorCode:'RUNNER_NOT_CONNECTED',diagnostic:{state:{lastAction:'send',workspaceCount:0}}});
  expect(JSON.stringify(events)).not.toContain('private');
});

it('does not attach one-off history to an automatic error when enabling diagnostics', async () => {
  setRecording(true);
  recordDiagnosticStep('chat_delete');
  await updatePrivacy({errorDiagnostics:true});
  await captureError({name:'TypeError'},'renderer');
  expect(events[0]).toMatchObject({diagnostic:{steps:[]}});
});

it('distinguishes a missing target runner from the connected foreground runner', async () => {
  const { instrument } = await import('./observe');
  const { IpcError } = await import('@moxxy/desktop-ipc-contract/dispatch');
  await updatePrivacy({errorDiagnostics:true});
  updateDiagnosticState({connected:true});
  await expect(instrument('session.runTurn', {}, async () => {
    throw new IpcError('not-connected','unavailable');
  })).rejects.toThrow();
  await vi.waitFor(() => expect(events[0]).toMatchObject({
    diagnostic:{state:{connected:true,targetConnected:false}},
  }));
});

it('does not let a one-time request erase automatic history', async () => {
  await updatePrivacy({errorDiagnostics:true});
  recordDiagnosticStep('workspace_switch');
  expect(setRecording(true)).toBeNull();
  const context = previewFeedback({area:'chat', symptom:'broken'})?.diagnostic;
  expect(context?.steps).toHaveLength(1);
});

it('keeps state for manual reporting after revocation but forgets every prior action', async () => {
  await updatePrivacy({errorDiagnostics:true});
  updateDiagnosticState({view:'browser', connected:true});
  recordDiagnosticStep('browser');
  await updatePrivacy({errorDiagnostics:false});
  const context = previewFeedback({area:'browser',symptom:'error'})?.diagnostic;
  expect(context).toMatchObject({state:{view:'browser', connected:true},steps:[]});
  expect(context?.state.lastAction).toBeUndefined();
});

it('keeps the most recent contextual error code in the reviewed reproduction only', async () => {
  const input = {area:'chat', symptom:'broken'} as const;
  setRecording(true);
  await captureError({code:'RUNNER_NOT_CONNECTED',message:'private'},'main');
  const preview = previewFeedback(input);
  expect(preview).toMatchObject({kind:'manual',errorCode:'RUNNER_NOT_CONNECTED',process:'main'});
  expect(JSON.stringify(preview)).not.toContain('private');
  expect(events).toHaveLength(0);
  setRecording(false);
  expect(previewFeedback(input)?.errorCode).toBeUndefined();
});

describe('chat send failure notice', () => {
  async function sendFailure(visibility = 'foreground') {
    const { desktopEventBus } = await import('../event-bus');
    const { instrument } = await import('./observe');
    const { IpcError } = await import('@moxxy/desktop-ipc-contract/dispatch');
    const notices: unknown[] = [];
    const detach = desktopEventBus.addSink({
      broadcast(channel, payload) {
        if (channel === 'chat.sendFailed') notices.push(payload);
      },
    });
    try {
      const problem = new IpcError('not-connected', 'private workspace');
      problem.stack = stack;
      await expect(instrument('session.runTurn', { visibility, prompt: 'private chat' }, async () => {
        throw problem;
      })).rejects.toBe(problem);
      return notices;
    } finally {
      detach();
    }
  }

  it('offers the sanitized report for exactly this failure without sending it', async () => {
    const notices = await sendFailure();
    expect(notices).toMatchObject([{
      reason: 'disconnected',
      report: { errorCode: 'RUNNER_NOT_CONNECTED', process: 'main', frames: [{ function: 'ChatView', line: 12 }] },
    }]);
    expect(JSON.stringify(notices)).not.toMatch(/private|secret|not connected to a runner/);
    expect(events).toHaveLength(0);
  });

  it('does not request a second send when diagnostics is automatic', async () => {
    await updatePrivacy({ errorDiagnostics: true });
    expect(await sendFailure()).toEqual([{ reason: 'disconnected', report: null }]);
    await vi.waitFor(() => expect(events).toHaveLength(1));
  });

  it('still explains the failure without a relay and ignores background sends', async () => {
    configure(false);
    expect(await sendFailure()).toEqual([{ reason: 'disconnected', report: null }]);
    expect(await sendFailure('background')).toEqual([]);
  });
});

it('separates missing workspaces and dropped connections at the same send site', async () => {
  const { instrument } = await import('./observe');
  const { IpcError } = await import('@moxxy/desktop-ipc-contract/dispatch');
  await updatePrivacy({ errorDiagnostics: true });
  for (const code of ['no-workspace', 'not-connected', 'no-workspace']) {
    await expect(instrument('session.runTurn', {}, async () => {
      throw new IpcError(code, 'private');
    })).rejects.toThrow('private');
  }
  await vi.waitFor(() => expect(events).toHaveLength(2));
  expect(events).toEqual(expect.arrayContaining(['no_workspace', 'not_connected'].map(cause =>
    expect.objectContaining({ diagnostic: expect.objectContaining({ failure: { source: 'connection', cause } }) }))));
});

it('carries only safe tool validation details into a recorded reproduction', async () => {
  const { trackTurn } = await import('./turn');
  setRecording(true);
  const turn = trackTurn('turn', { activeProvider: 'custom' });
  const call = { turnId: 'turn', callId: 'private' };
  const validation = { stage: 'input', field: 'command', rule: 'type', expected: 'string', received: 'number' };
  turn.event({ ...call, type: 'tool_call_requested', name: 'terminal', input: { command: 12345 } });
  turn.event({ ...call, type: 'tool_result', ok: false, error: { kind: 'threw', message: 'private', validation } });
  const preview = previewFeedback({ area: 'terminal', symptom: 'error' });
  expect(preview?.diagnostic?.failure).toEqual({ source: 'tool', cause: 'invalid_input', operation: 'run',
    field: 'command', rule: 'type', expected: 'string', received: 'number' });
  expect(JSON.stringify(preview)).not.toMatch(/12345|private/);
  expect(events).toHaveLength(0);
  setRecording(false);
  expect(previewFeedback({ area: 'terminal', symptom: 'error' })?.diagnostic?.failure).toBeUndefined();
});

it('reports a timeout and a validation error independently and drops unrecognized tool fields', async () => {
  const { trackTurn } = await import('./turn');
  await updatePrivacy({ errorDiagnostics: true });
  const turn = trackTurn('turn', { activeProvider: 'custom' });
  const issues = [{ kind: 'timeout' }, { kind: 'threw', validation: { stage: 'output', field: 'private',
    rule: 'schema', received: 'private', raw: 'private' } }, { kind: 'denied' }, { kind: 'aborted' }];
  for (const error of issues) {
    const call = { turnId: 'turn', callId: error.kind };
    turn.event({ ...call, type: 'tool_call_requested', name: 'browser_click' });
    turn.event({ ...call, type: 'tool_result', ok: false, error });
  }
  await vi.waitFor(() => expect(events).toHaveLength(2));
  expect(events).toContainEqual(expect.objectContaining({ diagnostic: expect.objectContaining({
    failure: { source: 'tool', operation: 'click', cause: 'invalid_output', rule: 'schema' },
  }) }));
  expect(JSON.stringify(events)).not.toContain('private');
});

it('retains the renderer exit code and its last known responsiveness over a restart', async () => {
  const { recordRendererExit } = await import('./error-reports');
  recordRendererExit({ reason: 'crashed', exitCode: -1073741819 }, 'unresponsive');
  configure();
  expect(pendingCrashForReview()).toMatchObject({
    errorCode: 'crashed', frames: [], diagnostic: {
      failure: { source: 'renderer', cause: 'crashed', exitCode: -1073741819, phase: 'unresponsive' },
    },
  });
  await dismissPendingCrash();
  recordRendererExit({ reason: 'clean-exit', exitCode: 0 }, 'ready');
  expect(pendingCrashForReview()).toBeNull();
});

it('freezes the failing state and action timeline before returning to Settings to review', async () => {
  const { instrument } = await import('./observe');
  const { IpcError } = await import('@moxxy/desktop-ipc-contract/dispatch');
  setRecording(true);
  updateDiagnosticState({ view: 'chat', workspaceCount: 0 });
  await expect(instrument('session.runTurn', {}, async () => {
    throw new IpcError('no-workspace', 'no active workspace');
  })).rejects.toThrow();
  updateDiagnosticState({ view: 'settings', workspaceCount: 1 });
  recordDiagnosticStep('view', undefined, 'settings');
  const report = previewFeedback({ area: 'chat', symptom: 'error' });
  expect(report?.diagnostic).toMatchObject({
    state: { view: 'chat', workspaceCount: 0, targetConnected: false, lastAction: 'send' },
    steps: [{ action: 'send', outcome: 'failure' }],
    failure: { source: 'connection', cause: 'no_workspace' },
  });
  expect(events).toHaveLength(0);
});

it('names the system code behind a failed setup, also when the error wraps it', async () => {
  const { instrument } = await import('./observe');
  await updatePrivacy({ errorDiagnostics: true });
  const cause = Object.assign(new Error("EISDIR: illegal operation on a directory, open '/Users/private/.moxxy/vault'"),
    { code: 'EISDIR', syscall: 'open', path: '/Users/private/.moxxy/vault' });
  await expect(instrument('onboarding.saveProviderKey', { provider: 'openai', secret: 'private' }, async () => {
    throw new Error('vault: could not save the key', { cause });
  })).rejects.toThrow();
  await vi.waitFor(() => expect(events).toHaveLength(1));
  expect(events[0]).toMatchObject({
    errorCode: 'PROVIDER_SETUP_FAILED',
    diagnostic: { category: 'configuration', failure: { source: 'system', cause: 'EISDIR', syscall: 'open' } },
  });
  expect(JSON.stringify(events)).not.toContain('private');
});

it('reports the machine code of a failed Computer Use step and nothing for a step a grant blocked', async () => {
  const { trackTurn } = await import('./turn');
  await updatePrivacy({ errorDiagnostics: true });
  const turn = trackTurn('turn', { activeProvider: 'custom' });
  for (const [callId, code] of [['a', 'app_not_allowed'], ['b', 'hit_test_mismatch'], ['c', 'private_code']] as const) {
    turn.event({ type: 'tool_call_requested', turnId: 'turn', callId, name: 'computer_click' });
    turn.event({ type: 'tool_result', turnId: 'turn', callId, ok: false, error: { kind: 'threw', code, message: 'private' } });
  }
  await vi.waitFor(() => expect(events).toHaveLength(2));
  expect(events.map((event) => (event.diagnostic as { failure: unknown }).failure)).toEqual([
    { source: 'tool', operation: 'click', cause: 'failed', code: 'hit_test_mismatch' },
    { source: 'tool', operation: 'click', cause: 'failed' },
  ]);
  expect(JSON.stringify(events)).not.toContain('private');
});

it('reports a runtime the launch could not prepare, with its system code', async () => {
  const { recordInstallResult } = await import('./observe');
  await updatePrivacy({ errorDiagnostics: true });
  recordInstallResult('node', 'success', 10);
  recordInstallResult('cli', 'failure', 20, Object.assign(new Error('private'), { code: 'ENOSPC', syscall: 'write' }));
  await vi.waitFor(() => expect(events).toHaveLength(1));
  expect(events[0]).toMatchObject({
    errorCode: 'CLI_INSTALL_FAILED',
    diagnostic: { failure: { source: 'system', cause: 'ENOSPC', syscall: 'write' } },
  });
  expect(JSON.stringify(events)).not.toContain('private');
});
