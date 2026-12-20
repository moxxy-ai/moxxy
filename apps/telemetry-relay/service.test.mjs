import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { createRelay } from './service.mjs';

// A stand-in OpenPanel on a real local port: the relay's only outside party.
async function startOpenPanel(t) {
  const calls = [];
  let status = 200;
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    calls.push({ url: req.url, headers: req.headers, body: JSON.parse(body) });
    res.writeHead(status, { 'content-type': 'application/json' }).end('{}');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return { calls, url: `http://127.0.0.1:${server.address().port}`, fail: (s) => { status = s; } };
}

async function startRelay(t, openPanel, options = {}) {
  const server = createServer(createRelay({
    openPanelUrl: openPanel.url, clientId: 'client-test', clientSecret: 'secret-test', ...options,
  }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    post: (body, headers = {}) => fetch(base + '/v1/events', {
      method: 'POST', headers: { 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  };
}

const installId = randomUUID();
const event = (changes = {}) => ({
  id: randomUUID(), name: 'desktop_task_completed', installId,
  occurredAt: '2026-12-17T10:00:00.000Z', appVersion: '1.2.3', platform: 'darwin', arch: 'arm64', ...changes,
});

test('answers the health check', async (t) => {
  const relay = await startRelay(t, await startOpenPanel(t));
  const res = await fetch(relay.base + '/healthz');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok' });
});

test('forwards each event to OpenPanel with the secret, the install as profile and only approved fields', async (t) => {
  const openPanel = await startOpenPanel(t);
  // A self-hosted OpenPanel serves its API under /api.
  const relay = await startRelay(t, openPanel, { openPanelUrl: openPanel.url + '/api' });
  const feature = event({ name: 'desktop_feature_used', feature: 'voice' });
  const res = await relay.post({ events: [event(), feature] }, { 'x-forwarded-for': '203.0.113.9' });
  assert.equal(res.status, 202);
  assert.equal(openPanel.calls.length, 2);
  const [first, second] = openPanel.calls;
  assert.equal(first.url, '/api/track');
  assert.equal(first.headers['openpanel-client-id'], 'client-test');
  assert.equal(first.headers['openpanel-client-secret'], 'secret-test');
  assert.equal(first.headers['x-client-ip'], undefined);
  assert.equal(first.headers['x-forwarded-for'], undefined);
  assert.deepEqual(first.body, {
    type: 'track',
    payload: {
      name: 'desktop_task_completed', profileId: installId,
      // __ip: a private address, so OpenPanel looks up no place, not even
      // where the relay runs (it would use the relay's address otherwise).
      properties: { appVersion: '1.2.3', platform: 'darwin', arch: 'arm64', __timestamp: '2026-12-17T10:00:00.000Z', __ip: '127.0.0.1' },
    },
  });
  assert.equal(second.body.payload.properties.feature, 'voice');
});

test('rejects anything outside the event contract and forwards nothing', async (t) => {
  const openPanel = await startOpenPanel(t);
  const relay = await startRelay(t, openPanel);
  for (const body of [
    { events: [{ ...event(), prompt: 'secret chat' }] },
    { events: [event({ name: 'desktop_chat_text' })] },
    { events: [] },
    { events: [event()], extra: 1 },
    'not json',
  ]) {
    assert.equal((await relay.post(body)).status, 400);
  }
  const wrongType = await fetch(relay.base + '/v1/events', { method: 'POST', body: JSON.stringify({ events: [event()] }) });
  assert.equal(wrongType.status, 415);
  assert.equal((await fetch(relay.base + '/v1/events')).status, 405);
  assert.equal((await fetch(relay.base + '/other')).status, 404);
  assert.equal(openPanel.calls.length, 0);
});

test('refuses a body over the size cap', async (t) => {
  const openPanel = await startOpenPanel(t);
  const relay = await startRelay(t, openPanel);
  const res = await relay.post({ events: [event({ appVersion: '1.0.0-' + 'a'.repeat(40_000) })] });
  assert.equal(res.status, 413);
  assert.equal(openPanel.calls.length, 0);
});

test('counts a retried event once', async (t) => {
  const openPanel = await startOpenPanel(t);
  const relay = await startRelay(t, openPanel);
  const sent = event();
  assert.equal((await relay.post({ events: [sent] })).status, 202);
  assert.equal((await relay.post({ events: [sent, event()] })).status, 202);
  assert.equal(openPanel.calls.length, 2);
});

test('reports an OpenPanel outage so the app retries, then forwards what was missed once', async (t) => {
  const openPanel = await startOpenPanel(t);
  const relay = await startRelay(t, openPanel);
  const sent = event();
  openPanel.fail(503);
  assert.equal((await relay.post({ events: [sent] })).status, 502);
  openPanel.fail(200);
  assert.equal((await relay.post({ events: [sent] })).status, 202);
  assert.equal((await relay.post({ events: [sent] })).status, 202);
  assert.equal(openPanel.calls.filter((c) => c.body.payload.name === sent.name).length, 2);
});

test('limits how often one address may post', async (t) => {
  const openPanel = await startOpenPanel(t);
  const relay = await startRelay(t, openPanel, { maxRequestsPerMinute: 2 });
  assert.equal((await relay.post({ events: [event()] }, { 'x-forwarded-for': '198.51.100.1' })).status, 202);
  assert.equal((await relay.post({ events: [event()] }, { 'x-forwarded-for': '198.51.100.1' })).status, 202);
  const limited = await relay.post({ events: [event()] }, { 'x-forwarded-for': '198.51.100.1' });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  assert.equal((await relay.post({ events: [event()] }, { 'x-forwarded-for': '198.51.100.2' })).status, 202);
  assert.equal(openPanel.calls.length, 3);
});

test('flattens approved v2 properties only after checking the entire batch', async (t) => {
  const panel = await startOpenPanel(t);
  const relay = await startRelay(t, panel);
  const data = { tool: 'terminal', operation: 'run', outcome: 'success', durationMs: 25 };
  const row = event({ name: 'desktop_tool', version: 2, data });
  assert.equal((await relay.post({ events: [row, { ...row, data: { ...data, text: 'secret' } }] })).status, 400);
  assert.equal(panel.calls.length, 0);
  assert.equal((await relay.post({ events: [row] })).status, 202);
  assert.deepEqual(panel.calls[0].body.payload.properties, {
    ...data, version: 2, appVersion: row.appVersion, arch: row.arch, platform: row.platform,
    __timestamp: row.occurredAt, __ip: '127.0.0.1',
  });
});

test('requires a JSON media type and accepts a charset parameter', async (t) => {
  const panel = await startOpenPanel(t);
  const relay = await startRelay(t, panel);
  for (const type of ['application/jsonp', 'application/json-extra']) {
    assert.equal((await relay.post({ events: [event()] }, { 'content-type': type })).status, 415);
  }
  assert.equal(panel.calls.length, 0);
  assert.equal((await relay.post({ events: [event()] }, { 'content-type': 'Application/JSON; charset=utf-8' })).status, 202);
});
