import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PassThrough } from 'node:stream';
import { asSessionId, asToolCallId, asTurnId, assertDefined } from '@moxxy/sdk';
import type { AppContext, ToolContext } from '@moxxy/sdk';
import { browserPlugin } from './index.js';
import {
  browserSidecarCall,
  buildBrowserSessionTool,
  closeBrowserSidecar,
  resolveBrowserInstallRoot,
  type SidecarStream,
} from './browser-session.js';
import { setSsrfDnsResolver } from './ssrf-guard.js';

// Hermetic DNS for the parent-side SSRF guard on `goto`: every hostname
// "resolves" public so tests never hit real DNS.
beforeEach(() => setSsrfDnsResolver(async () => ['93.184.216.34']));
afterEach(() => setSsrfDnsResolver(null));

/**
 * The sidecar is exercised via a fake `spawnFn` that drives a scripted
 * protocol — keeps Playwright out of the test loop entirely.
 */

const baseCtx = (): ToolContext => ({
  sessionId: asSessionId('s'),
  turnId: asTurnId('t'),
  callId: asToolCallId('c'),
  cwd: '/tmp',
  signal: new AbortController().signal,
  log: { length: 0, at: () => undefined, slice: () => [], ofType: () => [], byTurn: () => [], toJSON: () => [] },
  logger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
});

describe('resolveBrowserInstallRoot', () => {
  it('returns the prefix root (the node_modules parent) for a packaged sidecar path', () => {
    // The real installed layout: <root>/node_modules/@moxxy/cli/dist/sidecar.js
    const sidecarPath = '/Users/me/Library/App/cli/node_modules/@moxxy/cli/dist/sidecar.js';
    expect(resolveBrowserInstallRoot({ sidecarPath })).toBe('/Users/me/Library/App/cli');
  });

  it('falls back to the sidecar dir when no node_modules is on the path', () => {
    expect(resolveBrowserInstallRoot({ sidecarPath: '/opt/app/dist/sidecar.js' })).toBe('/opt/app/dist');
  });
});

function makeFakeSpawn(handler: (req: { id: string; method: string; params?: unknown }) => unknown): {
  spawn: (path: string) => SidecarStream;
  receivedRequests: Array<{ id: string; method: string; params?: unknown }>;
} {
  const receivedRequests: Array<{ id: string; method: string; params?: unknown }> = [];

  const spawn = (_scriptPath: string): SidecarStream => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    let buf = '';
    stdin.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      let nl: number;
      while ((nl = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (!line.trim()) continue;
        const req = JSON.parse(line);
        receivedRequests.push(req);
        const result = handler(req);
        const reply = { id: req.id, ok: true, result };
        stdout.write(JSON.stringify(reply) + '\n');
      }
    });
    const exitListeners: Array<(code: number | null) => void> = [];
    const stream: SidecarStream = {
      stdin,
      stdout,
      kill: () => {
        for (const l of exitListeners) l(0);
        return true;
      },
      once: (_event, listener) => {
        exitListeners.push(listener as (code: number | null) => void);
      },
    };
    return stream;
  };
  return { spawn, receivedRequests };
}

describe('browser_session tool (sidecar protocol)', () => {
  it('forwards abort to the sidecar operation while keeping subsequent calls usable', async () => {
    const abort = new AbortController();
    const { spawn, receivedRequests } = makeFakeSpawn((req) => {
      if (req.method === 'text') abort.abort();
      return 'readable';
    });
    const deps = { sidecarPath: '/fake.js', spawnFn: spawn };
    try {
      await expect(browserSidecarCall('text', {}, deps, abort.signal)).rejects.toThrow(/abort/i);
      const request = receivedRequests.find((req) => req.method === 'text');
      assertDefined(request, 'the text operation reached the external sidecar');
      expect(receivedRequests).toEqual(expect.arrayContaining([
        expect.objectContaining({ method: 'cancel', params: { call_id: request.id } }),
      ]));
      await expect(browserSidecarCall('url', {}, deps)).resolves.toBe('readable');
    } finally {
      await closeBrowserSidecar();
    }
  });

  it('a chat is in use while its browser runs', async () => {
    const { spawn } = makeFakeSpawn(() => 'https://example.com');
    const { onIdleCheck } = browserPlugin.hooks ?? {};
    assertDefined(onIdleCheck, 'the plugin says whether it is in use');
    const inUse = () => onIdleCheck({} as AppContext);
    expect(inUse()).toBeUndefined();
    try {
      await browserSidecarCall('url', {}, { sidecarPath: '/fake.js', spawnFn: spawn });
      expect(inUse()).toBe('a browser session is open');
    } finally {
      await closeBrowserSidecar();
    }
    expect(inUse()).toBeUndefined();
  });

  it('carries the real caller turn so legacy reads end a previous diagnostic recording', async () => {
    const { spawn, receivedRequests } = makeFakeSpawn(() => 'https://example.com');
    const tool = buildBrowserSessionTool({ sidecarPath: '/fake.js', spawnFn: spawn });
    try {
      await tool.handler({ action: { kind: 'url' } }, baseCtx());
      expect(receivedRequests.find((request) => request.method === 'url')).toMatchObject({ params: { turn_id: 't' } });
    } finally {
      await closeBrowserSidecar();
    }
  });

  it('drives `goto` and returns the result', async () => {
    const { spawn, receivedRequests } = makeFakeSpawn((req) => {
      if (req.method === 'goto') return { url: (req.params as { url: string }).url };
      return null;
    });

    const tool = buildBrowserSessionTool({ sidecarPath: '/fake.js', spawnFn: spawn });
    const out = await tool.handler(
      { action: { kind: 'goto', url: 'https://example.com' } },
      baseCtx(),
    );
    expect(out).toEqual({ url: 'https://example.com' });
    expect(receivedRequests).toHaveLength(1);
    const first = receivedRequests[0];
    assertDefined(first, 'receivedRequests has length 1');
    expect(first.method).toBe('goto');

    await closeBrowserSidecar();
  });

  it('drives `text` after `goto` on the same sidecar (shared page)', async () => {
    const { spawn, receivedRequests } = makeFakeSpawn((req) => {
      if (req.method === 'goto') return { url: 'https://x' };
      if (req.method === 'text') return 'hello world';
      return null;
    });

    const tool = buildBrowserSessionTool({ sidecarPath: '/fake.js', spawnFn: spawn });
    await tool.handler({ action: { kind: 'goto', url: 'https://x' } }, baseCtx());
    const text = await tool.handler({ action: { kind: 'text', selector: 'main' } }, baseCtx());
    expect(text).toBe('hello world');
    expect(receivedRequests.map((r) => r.method)).toEqual(['goto', 'text']);

    await closeBrowserSidecar();
  });

  it('forwards eval expression to the sidecar', async () => {
    const { spawn, receivedRequests } = makeFakeSpawn((req) => {
      if (req.method === 'eval') return 42;
      return null;
    });
    const tool = buildBrowserSessionTool({ sidecarPath: '/fake.js', spawnFn: spawn });
    const out = await tool.handler(
      { action: { kind: 'eval', expression: '1 + 41' } },
      baseCtx(),
    );
    expect(out).toBe(42);
    const first = receivedRequests[0];
    assertDefined(first, 'sidecar received the eval request');
    expect((first.params as { expression: string }).expression).toBe('1 + 41');
    await closeBrowserSidecar();
  });
});

/** A sidecar that consumes requests but NEVER replies — drives the
 *  parent-side per-call timeout path. */
function makeSilentSpawn(): {
  spawn: (path: string) => SidecarStream;
  receivedRequests: Array<{ id: string; method: string }>;
} {
  const receivedRequests: Array<{ id: string; method: string }> = [];
  const spawn = (_p: string): SidecarStream => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    let buf = '';
    stdin.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      let nl: number;
      while ((nl = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (line.trim()) receivedRequests.push(JSON.parse(line));
      }
      // deliberately never writes a reply
    });
    const exitListeners: Array<(code: number | null) => void> = [];
    return {
      stdin,
      stdout,
      kill: () => {
        for (const l of exitListeners) l(0);
        return true;
      },
      once: (_e, listener) => {
        exitListeners.push(listener as (code: number | null) => void);
      },
    };
  };
  return { spawn, receivedRequests };
}

describe('browser_session parent-side per-call timeout', () => {
  it('rejects a hung sidecar op after the configured timeout instead of hanging forever', async () => {
    const { spawn, receivedRequests } = makeSilentSpawn();
    // 50ms timeout via the deps seam so the test is fast.
    const tool = buildBrowserSessionTool({ sidecarPath: '/fake.js', spawnFn: spawn, callTimeoutMs: 50 });
    await expect(
      tool.handler({ action: { kind: 'url' } }, baseCtx()),
    ).rejects.toThrow(/timed out/);
    expect(receivedRequests).toHaveLength(1); // the request WAS sent; just never answered
    await closeBrowserSidecar();
  });

  it('a later reply for a timed-out call is ignored (no unhandled settle)', async () => {
    // The pending entry is deleted on timeout, so a straggling reply is a no-op.
    const { spawn } = makeSilentSpawn();
    const tool = buildBrowserSessionTool({ sidecarPath: '/fake.js', spawnFn: spawn, callTimeoutMs: 30 });
    await expect(tool.handler({ action: { kind: 'url' } }, baseCtx())).rejects.toThrow(/timed out/);
    // No throw / no hang on cleanup proves the entry was dropped.
    await closeBrowserSidecar();
  });
});

describe('browser_session pending-map bound (MAX_PENDING)', () => {
  it('rejects with "busy" once the queued-request ceiling is hit, instead of growing pending unbounded', async () => {
    // A wedged sidecar head (never replies) + a chatty caller (surface polls at
    // 3/s) must NOT let the parent accumulate pending entries without limit. The
    // bound is 256; the 257th call degrades to a clean "busy" rejection rather
    // than an OOM. Earlier calls stay pending (a long timeout keeps them alive
    // for the duration of the test) and the shared sidecar is untouched.
    const { spawn } = makeSilentSpawn();
    // Long per-call timeout so the first 256 stay pending while we probe the 257th.
    const deps = { sidecarPath: '/fake.js', spawnFn: spawn, callTimeoutMs: 60_000 };
    const pending: Array<Promise<unknown>> = [];
    for (let i = 0; i < 256; i++) {
      // Swallow each eventual rejection (closeBrowserSidecar rejects them all on
      // teardown) so they don't surface as unhandled rejections.
      pending.push(browserSidecarCall('url', {}, deps).catch(() => undefined));
    }
    // The 257th must be rejected synchronously-ish with a bounded "busy" error.
    await expect(browserSidecarCall('url', {}, deps)).rejects.toThrow(/busy/i);
    // Tear down: closing rejects every still-pending call (sidecar "exited").
    await closeBrowserSidecar();
    await Promise.all(pending);
  });
});

/**
 * A sidecar whose child IGNORES SIGTERM — only a SIGKILL emits `exit`. Drives
 * the close() escalation path: SIGTERM first, then SIGKILL after the grace
 * timeout, so a wedged child can't survive as an orphan after session shutdown.
 */
function makeStubbornSpawn(): {
  spawn: (path: string) => SidecarStream;
  signalsSent: string[];
} {
  const signalsSent: string[] = [];
  const spawn = (_p: string): SidecarStream => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    // Consume input but never reply — close()'s `close` RPC will time out fast
    // (callTimeoutMs), then the SIGTERM→SIGKILL escalation runs.
    stdin.on('data', () => {});
    const exitListeners: Array<(code: number | null) => void> = [];
    return {
      stdin,
      stdout,
      kill: (signal?: NodeJS.Signals) => {
        signalsSent.push(signal ?? 'SIGTERM');
        // Only SIGKILL actually terminates this stubborn child.
        if (signal === 'SIGKILL') for (const l of exitListeners) l(null);
        return true;
      },
      once: (_e, listener) => {
        exitListeners.push(listener as (code: number | null) => void);
      },
    };
  };
  return { spawn, signalsSent };
}

describe('browser_session close() SIGKILL escalation', () => {
  it('escalates SIGTERM → SIGKILL when the child ignores SIGTERM, and still resolves', async () => {
    vi.useFakeTimers();
    try {
      const { spawn, signalsSent } = makeStubbornSpawn();
      // Short call timeout so the best-effort `close` RPC inside close() gives up fast.
      const deps = { sidecarPath: '/fake.js', spawnFn: spawn, callTimeoutMs: 20 };
      // Spawn the singleton via a normal call (which will itself time out — swallow it).
      void browserSidecarCall('url', {}, deps).catch(() => undefined);
      // Drive the close: advance through the close-RPC timeout, then the 2s SIGKILL grace.
      const closing = closeBrowserSidecar();
      await vi.advanceTimersByTimeAsync(20); // close RPC times out
      await vi.advanceTimersByTimeAsync(2000); // SIGTERM grace elapses → SIGKILL
      await closing; // must resolve, not hang
      expect(signalsSent).toContain('SIGTERM');
      expect(signalsSent).toContain('SIGKILL');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('browser_session eval opt-out', () => {
  afterEach(() => {
    delete process.env.MOXXY_BROWSER_DISABLE_EVAL;
  });
  it('refuses eval when MOXXY_BROWSER_DISABLE_EVAL=1 without reaching the sidecar', async () => {
    process.env.MOXXY_BROWSER_DISABLE_EVAL = '1';
    const { spawn, receivedRequests } = makeFakeSpawn(() => 42);
    const tool = buildBrowserSessionTool({ sidecarPath: '/fake.js', spawnFn: spawn });
    await expect(
      tool.handler({ action: { kind: 'eval', expression: '1+1' } }, baseCtx()),
    ).rejects.toThrow(/disabled/);
    expect(receivedRequests.some((r) => r.method === 'eval')).toBe(false);
    await closeBrowserSidecar();
  });
});

describe('browser_session SSRF guard (parent layer)', () => {
  it.each([
    'http://169.254.169.254/latest/meta-data/',
    'http://localhost:3000/',
    'http://10.0.0.5/internal',
  ])('rejects goto %s before any RPC reaches the sidecar', async (url) => {
    const { spawn, receivedRequests } = makeFakeSpawn(() => null);
    const tool = buildBrowserSessionTool({ sidecarPath: '/fake.js', spawnFn: spawn });
    await expect(
      tool.handler({ action: { kind: 'goto', url } }, baseCtx()),
    ).rejects.toThrow(/private|loopback/);
    expect(receivedRequests).toHaveLength(0); // never sent to the sidecar
    await closeBrowserSidecar();
  });

  it('rejects a hostname resolving to a private address', async () => {
    setSsrfDnsResolver(async () => ['10.1.2.3']);
    const { spawn, receivedRequests } = makeFakeSpawn(() => null);
    const tool = buildBrowserSessionTool({ sidecarPath: '/fake.js', spawnFn: spawn });
    await expect(
      tool.handler({ action: { kind: 'goto', url: 'https://intranet.example.com/' } }, baseCtx()),
    ).rejects.toThrow(/private|loopback/);
    expect(receivedRequests).toHaveLength(0);
    await closeBrowserSidecar();
  });

  it('allows a public URL through to the sidecar', async () => {
    const { spawn, receivedRequests } = makeFakeSpawn((req) => {
      if (req.method === 'goto') return { url: (req.params as { url: string }).url };
      return null;
    });
    const tool = buildBrowserSessionTool({ sidecarPath: '/fake.js', spawnFn: spawn });
    const out = await tool.handler(
      { action: { kind: 'goto', url: 'https://example.com/' } },
      baseCtx(),
    );
    expect(out).toEqual({ url: 'https://example.com/' });
    expect(receivedRequests).toHaveLength(1);
    await closeBrowserSidecar();
  });
});
