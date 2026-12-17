import { parseAnalyticsBatch } from '@moxxy/desktop-ipc-contract/telemetry';

// A batch of at most 50 small events stays far below this.
export const maxBytes = 32 * 1024;
// The desktop keeps an unsent event for a week, so remember ids a bit longer.
const seenForMs = 8 * 24 * 60 * 60 * 1000;
const maxSeen = 200_000;
const userAgent = 'MoxxyTelemetryRelay/1.0';
// OpenPanel places an event by the address that sent it, here the relay's.
// A private address in `__ip` has no place, so it records none.
const noLocation = '127.0.0.1';

// The one client address the proxy in front of us saw: the last hop it added.
// Used only for the rate limit; it is never stored or forwarded.
function clientAddress(req) {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return forwarded.at(-1) ?? req.socket.remoteAddress ?? 'unknown';
}

function rateLimiter(limit, now) {
  const windows = new Map();
  return (key) => {
    const minute = Math.floor(now() / 60_000);
    const entry = windows.get(key);
    if (!entry || entry.minute !== minute) {
      if (windows.size > 50_000) windows.clear();
      windows.set(key, { minute, count: 1 });
      return 0;
    }
    entry.count += 1;
    return entry.count > limit ? 60 - Math.floor((now() % 60_000) / 1000) : 0;
  };
}

// Event ids already forwarded. A retry of the same event is counted once.
function seenIds(now) {
  const seen = new Map();
  return {
    has: (id) => (seen.get(id) ?? 0) > now(),
    add: (id) => {
      if (seen.size >= maxSeen) {
        for (const [key, until] of seen) if (until <= now()) seen.delete(key);
        if (seen.size >= maxSeen) seen.delete(seen.keys().next().value);
      }
      seen.set(id, now() + seenForMs);
    },
  };
}

const trackBody = (event) => ({
  type: 'track',
  payload: {
    name: event.name,
    profileId: event.installId,
    properties: {
      appVersion: event.appVersion,
      platform: event.platform,
      arch: event.arch,
      ...(event.feature ? { feature: event.feature } : {}),
      __timestamp: event.occurredAt,
      __ip: noLocation,
    },
  },
});

export function createRelay({
  openPanelUrl, clientId, clientSecret, request = fetch, now = Date.now, maxRequestsPerMinute = 30,
}) {
  const trackUrl = openPanelUrl.replace(/\/+$/, '') + '/track';
  const limited = rateLimiter(maxRequestsPerMinute, now);
  const seen = seenIds(now);
  const pending = new Map();

  const forwardOnce = async (event) => {
    const response = await request(trackUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'openpanel-client-id': clientId,
        'openpanel-client-secret': clientSecret,
        'user-agent': userAgent,
      },
      body: JSON.stringify(trackBody(event)),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error('OpenPanel refused the event');
    seen.add(event.id);
  };
  // The same id arriving twice at once is forwarded once.
  const forward = (event) => {
    if (seen.has(event.id)) return Promise.resolve();
    let running = pending.get(event.id);
    if (!running) {
      running = forwardOnce(event).finally(() => pending.delete(event.id));
      pending.set(event.id, running);
    }
    return running;
  };

  return async (req, res) => {
    const end = (status, data, headers = {}) => {
      res.writeHead(status, { 'cache-control': 'no-store', 'content-type': 'application/json', ...headers });
      res.end(data === undefined ? undefined : JSON.stringify(data));
    };
    if (req.method === 'GET' && req.url === '/healthz') return end(200, { status: 'ok' });
    if (req.url !== '/v1/events') return end(404);
    if (req.method !== 'POST') return end(405);
    const retryAfter = limited(clientAddress(req));
    if (retryAfter) return end(429, undefined, { 'retry-after': String(retryAfter) });
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return end(415);
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxBytes) return end(413);
      chunks.push(chunk);
    }
    let input;
    try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return end(400); }
    const batch = parseAnalyticsBatch(input);
    if (!batch.ok) return end(400);
    const results = await Promise.allSettled(batch.events.map(forward));
    return end(results.every((r) => r.status === 'fulfilled') ? 202 : 502);
  };
}
