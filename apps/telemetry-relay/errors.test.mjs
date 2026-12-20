import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { createRelay } from './service.mjs';

// A stand-in GlitchTip on a real local port: the error path's only outside party.
async function startGlitchTip(t) {
  const calls = [];
  let status = 200;
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    calls.push({ url: req.url, headers: req.headers, lines: body.split('\n').filter(Boolean).map((line) => JSON.parse(line)) });
    res.writeHead(status, { 'content-type': 'application/json' }).end('{}');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return { calls, dsn: `http://publickey123@127.0.0.1:${server.address().port}/7`, fail: (s) => { status = s; } };
}

async function startRelay(t, options) {
  const server = createServer(createRelay({
    openPanelUrl: 'http://127.0.0.1:1', clientId: 'client-test', clientSecret: 'secret-test', ...options,
  }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    post: (body, headers = {}) => fetch(base + '/v1/errors', {
      method: 'POST', headers: { 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  };
}

const report = (changes = {}) => ({
  id: randomUUID(),
  kind: 'error',
  errorType: 'TypeError',
  errorCode: 'E_CHAT',
  process: 'renderer',
  appVersion: '0.54.1',
  platform: 'darwin',
  arch: 'arm64',
  environment: 'production',
  occurredAt: '2026-12-18T10:00:00.000Z',
  frames: [
    { file: 'app:///dist/assets/index-3f2a.js', function: 'ChatView', line: 12, column: 4031 },
    { file: 'app:///dist/assets/index-3f2a.js', function: 'renderRoot', line: 80, column: 2 },
  ],
  ...changes,
});

test('forwards a report to GlitchTip as one event made only of the report, from the relay', async (t) => {
  const glitchTip = await startGlitchTip(t);
  const relay = await startRelay(t, { glitchtipDsn: glitchTip.dsn });
  const sent = report();

  const res = await relay.post(sent, { 'x-forwarded-for': '203.0.113.9', 'user-agent': 'Moxxy/desktop secret-agent' });

  assert.equal(res.status, 202);
  assert.equal(glitchTip.calls.length, 1);
  const [{ url, headers, lines }] = glitchTip.calls;
  assert.ok(url.startsWith('/api/7/envelope/?'));
  assert.equal(new URLSearchParams(url.split('?')[1]).get('sentry_key'), 'publickey123');
  // GlitchTip stores the address a report comes from: it must be the relay's,
  // never the person's.
  assert.equal(headers['x-forwarded-for'], undefined);
  assert.equal(headers['x-real-ip'], undefined);
  assert.notEqual(headers['user-agent'], 'Moxxy/desktop secret-agent');
  const [, itemHeader, event] = lines;
  assert.equal(itemHeader.type, 'event');
  assert.equal(event.event_id, sent.id.replace(/-/g, ''));
  assert.equal(event.level, 'error');
  assert.equal(event.release, 'moxxy-desktop@0.54.1');
  assert.equal(event.environment, 'production');
  assert.deepEqual(event.tags, { process: 'renderer', kind: 'error' });
  assert.deepEqual(event.contexts, { os: { name: 'macOS' }, device: { arch: 'arm64' } });
  const [exception] = event.exception.values;
  assert.equal(exception.type, 'TypeError');
  assert.equal(exception.value, 'E_CHAT');
  // Sentry lists frames oldest first.
  assert.deepEqual(exception.stacktrace.frames.map((frame) => frame.function), ['renderRoot', 'ChatView']);
  assert.ok(exception.stacktrace.frames.every((frame) => frame.in_app === true));
  for (const absent of ['user', 'server_name', 'request', 'breadcrumbs', 'extra', 'message']) {
    assert.equal(Object.hasOwn(event, absent), false, absent);
  }
});

test('marks a crash as fatal and forwards it without frames', async (t) => {
  const glitchTip = await startGlitchTip(t);
  const relay = await startRelay(t, { glitchtipDsn: glitchTip.dsn });

  const res = await relay.post(report({ kind: 'crash', errorType: 'RendererGone', errorCode: 'oom', frames: [] }));

  assert.equal(res.status, 202);
  const [, , event] = glitchTip.calls[0].lines;
  assert.equal(event.level, 'fatal');
  assert.equal(event.exception.values[0].stacktrace, undefined);
  assert.deepEqual(event.exception.values[0].mechanism, { type: 'crash', handled: false });
});

test('rejects anything outside the report contract and forwards nothing', async (t) => {
  const glitchTip = await startGlitchTip(t);
  const relay = await startRelay(t, { glitchtipDsn: glitchTip.dsn });
  for (const body of [
    report({ message: 'secret chat text' }),
    report({ frames: [{ file: '/Users/someone/project/x.js', line: 1 }] }),
    report({ errorType: 'TypeError: secret chat text' }),
    'not json',
  ]) {
    assert.equal((await relay.post(body)).status, 400);
  }
  const wrongType = await fetch(relay.base + '/v1/errors', { method: 'POST', body: JSON.stringify(report()) });
  assert.equal(wrongType.status, 415);
  assert.equal((await fetch(relay.base + '/v1/errors')).status, 405);
  assert.equal(glitchTip.calls.length, 0);
});

test('sends a retried report once, and again after GlitchTip was down', async (t) => {
  const glitchTip = await startGlitchTip(t);
  const relay = await startRelay(t, { glitchtipDsn: glitchTip.dsn });
  const sent = report();

  glitchTip.fail(503);
  assert.equal((await relay.post(sent)).status, 502);
  glitchTip.fail(200);
  assert.equal((await relay.post(sent)).status, 202);
  assert.equal((await relay.post(sent)).status, 202);

  assert.equal(glitchTip.calls.length, 2);
});

test('answers 503 when this relay has no GlitchTip project', async (t) => {
  const relay = await startRelay(t, {});
  assert.equal((await relay.post(report())).status, 503);
});

test('associates each generated file with its own map only once', async (t) => {
  const glitchTip = await startGlitchTip(t);
  const relay = await startRelay(t, { glitchtipDsn: glitchTip.dsn });
  const buildId = randomUUID();
  const debugId = randomUUID();
  const frames = report().frames.map((frame) => ({ ...frame, debugId }));
  const res = await relay.post(report({ buildId, frames }));
  assert.equal(res.status, 202);
  const event = glitchTip.calls[0].lines[2];
  assert.equal(event.dist, buildId);
  assert.deepEqual(event.debug_meta.images, [{ type: 'sourcemap', code_file: frames[0].file, debug_id: debugId }]);
});

test('delivers only the reviewed manual fields and groups diagnostics without the note', async (t) => {
  const gt = await startGlitchTip(t);
  const relay = await startRelay(t, { glitchtipDsn: gt.dsn });
  const feedback = { area: 'chat', symptom: 'unresponsive', note: 'Could not start' };
  const diagnostic = { version: 2, state: { view: 'chat', connected: false }, category: 'application',
    steps: [{ action: 'workspace_delete', ageMs: 300 }] };
  const response = await relay.post(report({ kind: 'manual', feedback, diagnostic }));
  assert.equal(response.status, 202);
  const event = gt.calls[0].lines[2];
  assert.deepEqual(event.contexts.feedback, feedback);
  assert.equal(event.contexts.desktop.connected, false);
  assert.equal(event.breadcrumbs[0].message, 'workspace_delete');
  assert.equal(JSON.stringify(event.fingerprint).includes(feedback.note), false);
  assert.equal((await relay.post(report({ feedback }))).status, 400);
});

test('keeps bounded causes searchable and groups distinct tool failures separately', async (t) => {
  const gt = await startGlitchTip(t);
  const relay = await startRelay(t, { glitchtipDsn: gt.dsn });
  const post = failure => relay.post(report({ errorType: 'OperationError', process: 'runner',
    errorCode: 'TERMINAL_EXECUTION_FAILED', frames: [], diagnostic: {
      version: 2, state: { view: 'terminal' }, category: 'application', steps: [], failure,
    } }));
  const invalid = { source: 'tool', cause: 'invalid_input', operation: 'run', field: 'command',
    rule: 'type', expected: 'string', received: 'number' };
  assert.equal((await post(invalid)).status, 202);
  assert.equal((await post({ source: 'tool', cause: 'timeout', operation: 'run' })).status, 202);
  assert.equal((await post({ ...invalid, value: 'private' })).status, 400);
  const [input, timeout] = gt.calls.map(c => c.lines[2]);
  assert.deepEqual(input.contexts.failure, invalid);
  assert.equal(input.tags.cause, 'invalid_input');
  assert.notDeepEqual(input.fingerprint, timeout.fingerprint);
});

test('tags the system code and a tool machine code, so GlitchTip can filter by them', async (t) => {
  const gt = await startGlitchTip(t);
  const relay = await startRelay(t, { glitchtipDsn: gt.dsn });
  const post = (errorCode, failure) => relay.post(report({ errorType: 'OperationError', process: 'main', errorCode,
    frames: [], diagnostic: { version: 2, state: { view: 'onboarding' }, category: 'configuration', steps: [], failure } }));
  assert.equal((await post('PROVIDER_SETUP_FAILED', { source: 'system', cause: 'EISDIR', syscall: 'open' })).status, 202);
  assert.equal((await post('COMPUTER_ACTION_FAILED',
    { source: 'tool', cause: 'failed', operation: 'click', code: 'hit_test_mismatch' })).status, 202);
  const [system, tool] = gt.calls.map(c => c.lines[2]);
  assert.deepEqual(system.tags, { process: 'main', kind: 'error', category: 'configuration', cause: 'EISDIR', syscall: 'open' });
  assert.equal(tool.tags.code, 'hit_test_mismatch');
  assert.notDeepEqual(system.fingerprint, tool.fingerprint);
});
