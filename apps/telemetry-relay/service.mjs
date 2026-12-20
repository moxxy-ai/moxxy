import { parseErrorReport } from '@moxxy/desktop-ipc-contract/error-report';
import { parseAnalyticsBatch } from '@moxxy/desktop-ipc-contract/telemetry';
import { createGlitchTipSender } from './glitchtip.mjs';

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

// Ids already forwarded. A retry of the same event or report is counted once.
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
      ...(event.version === 2 ? { version: 2, ...event.data } : {}),
      appVersion: event.appVersion,
      platform: event.platform,
      arch: event.arch,
      ...(event.feature ? { feature: event.feature } : {}),
      __timestamp: event.occurredAt,
      __ip: noLocation,
    },
  },
});

// Runs `send` once per id: a retry after success is skipped, and the same id
// arriving twice at once is sent once.
function oncePerId(send, now) {
  const seen = seenIds(now);
  const pending = new Map();
  return (item) => {
    if (seen.has(item.id)) return Promise.resolve();
    let running = pending.get(item.id);
    if (!running) {
      running = send(item)
        .then(() => seen.add(item.id))
        .finally(() => pending.delete(item.id));
      pending.set(item.id, running);
    }
    return running;
  };
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) return { status: 413 };
    chunks.push(chunk);
  }
  try {
    return { input: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
  } catch {
    return { status: 400 };
  }
}

export function createRelay({
  openPanelUrl, clientId, clientSecret, glitchtipDsn, request = fetch, now = Date.now, maxRequestsPerMinute = 30,
}) {
  const trackUrl = openPanelUrl.replace(/\/+$/, '') + '/track';
  const limited = rateLimiter(maxRequestsPerMinute, now);
  const sendReport = glitchtipDsn ? oncePerId(createGlitchTipSender(glitchtipDsn, request), now) : null;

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
  };
  const forward = oncePerId(forwardOnce, now);

  return async (req, res) => {
    const end = (status, data, headers = {}) => {
      res.writeHead(status, { 'cache-control': 'no-store', 'content-type': 'application/json', ...headers });
      res.end(data === undefined ? undefined : JSON.stringify(data));
    };
    if (req.method === 'GET' && req.url === '/healthz') return end(200, { status: 'ok' });
    if (req.url !== '/v1/events' && req.url !== '/v1/errors') return end(404);
    if (req.method !== 'POST') return end(405);
    const retryAfter = limited(clientAddress(req));
    if (retryAfter) return end(429, undefined, { 'retry-after': String(retryAfter) });
    const [mediaType] = String(req.headers['content-type'] ?? '').split(';', 1);
    if (mediaType.trim().toLowerCase() !== 'application/json') return end(415);
    const { input, status } = await readJson(req);
    if (status) return end(status);

    if (req.url === '/v1/errors') {
      if (!sendReport) return end(503);
      const parsed = parseErrorReport(input);
      if (!parsed.ok) return end(400);
      try {
        await sendReport(parsed.report);
        return end(202);
      } catch {
        return end(502);
      }
    }

    const batch = parseAnalyticsBatch(input);
    if (!batch.ok) return end(400);
    const results = await Promise.allSettled(batch.events.map(forward));
    return end(results.every((r) => r.status === 'fulfilled') ? 202 : 502);
  };
}
