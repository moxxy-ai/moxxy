import { describe, it, expect, vi } from 'vitest';
import type { BrowserWindow, Session } from 'electron';
import {
  isSafeProviderName,
  assertSafeProviderName,
  isSafeExternalUrl,
  assertSafeExternalUrl,
  opensInBrowser,
  redactSecrets,
  clerkFrontendApiHost,
  clerkCspHostSources,
  clerkAccountPortalHost,
  installAccountPortalRecovery,
  installContentSecurityPolicy,
  lockDownNavigation,
} from './security';
import { assertDefined } from '@moxxy/sdk';

describe('provider-name validation', () => {
  it('accepts well-formed slugs', () => {
    for (const ok of ['openai', 'codex-agent', 'anthropic', 'z-ai', 'a', 'a0']) {
      expect(isSafeProviderName(ok)).toBe(true);
    }
  });

  it('rejects flag injection, separators, traversal, and casing', () => {
    for (const bad of [
      '--help',
      '-x',
      'OpenAI',
      'foo bar',
      'foo;rm -rf /',
      '../etc',
      'a/b',
      'a.b',
      'foo\nbar',
      '',
      'x'.repeat(65),
    ]) {
      expect(isSafeProviderName(bad)).toBe(false);
      expect(() => assertSafeProviderName(bad)).toThrow();
    }
  });
});

describe('navigation lockdown', () => {
  /** Minimal BrowserWindow stand-in: captures the will-navigate/redirect
   *  guards so a test can replay navigations against them. */
  function fakeWindow(currentUrl: string): {
    win: BrowserWindow;
    setUrl: (u: string) => void;
    allows: (url: string) => boolean;
  } {
    let url = currentUrl;
    const handlers = new Map<string, (e: { preventDefault: () => void }, u: string) => void>();
    const wc = {
      getURL: () => url,
      on: (ev: string, fn: (e: { preventDefault: () => void }, u: string) => void) => {
        handlers.set(ev, fn);
      },
      setWindowOpenHandler: () => undefined,
    };
    return {
      handlers,
      win: { webContents: wc } as unknown as BrowserWindow,
      setUrl: (u) => {
        url = u;
      },
      allows: (target) => {
        let prevented = false;
        const willNavigate = handlers.get('will-navigate');
        assertDefined(willNavigate, 'will-navigate handler');
        willNavigate({ preventDefault: () => (prevented = true) }, target);
        return !prevented;
      },
    };
  }

  describe('webview attachment', () => {
    /**
     * The agent's browser pane needs a real Chromium view composited by the
     * window — that is what removes the screenshot pipeline entirely. Getting
     * one means letting the renderer attach a `<webview>`, which is only safe
     * because main rewrites the privileges at attach time. These tests pin
     * that: the renderer may ask, but it never decides.
     */
    function attachOnce(handlers: Map<string, unknown>, asked: Record<string, unknown>) {
      const handler = handlers.get('will-attach-webview') as
        | ((e: { preventDefault: () => void }, wp: Record<string, unknown>, p: Record<string, unknown>) => void)
        | undefined;
      assertDefined(handler, 'will-attach-webview handler');
      let prevented = false;
      const webPreferences: Record<string, unknown> = {};
      const params: Record<string, unknown> = { ...asked };
      handler({ preventDefault: () => (prevented = true) }, webPreferences, params);
      return { prevented, webPreferences, params };
    }

    it('refuses attachment unless the window opted in', () => {
      const { win, handlers } = fakeWindow('https://desktop.moxxy.ai:51789/');
      lockDownNavigation(win);

      expect(attachOnce(handlers, {}).prevented).toBe(true);
    });

    it('permits attachment when the window opted in', () => {
      const { win, handlers } = fakeWindow('https://desktop.moxxy.ai:51789/');
      lockDownNavigation(win, { webviewAttach: { partition: 'persist:moxxy-browser' } });

      expect(attachOnce(handlers, {}).prevented).toBe(false);
    });

    it('overrides a renderer that asks for node integration', () => {
      const { win, handlers } = fakeWindow('https://desktop.moxxy.ai:51789/');
      lockDownNavigation(win, { webviewAttach: { partition: 'persist:moxxy-browser' } });

      const { params, webPreferences } = attachOnce(handlers, {
        nodeIntegration: true,
        nodeIntegrationInSubFrames: true,
      });

      expect(params.nodeIntegration).toBe(false);
      expect(params.nodeIntegrationInSubFrames).toBe(false);
      expect(webPreferences.nodeIntegration).toBe(false);
      expect(webPreferences.sandbox).toBe(true);
      expect(webPreferences.contextIsolation).toBe(true);
      expect(webPreferences.webSecurity).toBe(true);
    });

    it('strips a preload the renderer chose', () => {
      const { win, handlers } = fakeWindow('https://desktop.moxxy.ai:51789/');
      lockDownNavigation(win, { webviewAttach: { partition: 'persist:moxxy-browser' } });

      const { params } = attachOnce(handlers, { preload: '/tmp/evil.js' });

      expect(params.preload).toBeUndefined();
    });

    it('installs only the preload main named', () => {
      const { win, handlers } = fakeWindow('https://desktop.moxxy.ai:51789/');
      lockDownNavigation(win, {
        webviewAttach: { partition: 'persist:moxxy-browser', preload: '/app/browser-preload.js' },
      });

      const { params } = attachOnce(handlers, { preload: '/tmp/evil.js' });

      expect(params.preload).toBe('/app/browser-preload.js');
    });

    it('forces the session partition regardless of what was requested', () => {
      const { win, handlers } = fakeWindow('https://desktop.moxxy.ai:51789/');
      lockDownNavigation(win, { webviewAttach: { partition: 'persist:moxxy-browser' } });

      const { params } = attachOnce(handlers, { partition: 'persist:somewhere-else' });

      expect(params.partition).toBe('persist:moxxy-browser');
    });

    it('refuses to let a page inside the browser embed further webviews', () => {
      const { win, handlers } = fakeWindow('https://desktop.moxxy.ai:51789/');
      lockDownNavigation(win, { webviewAttach: { partition: 'persist:moxxy-browser' } });

      const { params, webPreferences } = attachOnce(handlers, { webPreferences: { webviewTag: true } });

      expect((params.webPreferences as Record<string, unknown>).webviewTag).toBe(false);
      expect(webPreferences.webviewTag).toBe(false);
    });
  });

  it('blocks every off-origin navigation by default, keeps same-origin', () => {
    const { win, allows } = fakeWindow('https://desktop.moxxy.ai:51789/');
    lockDownNavigation(win);
    expect(allows('https://desktop.moxxy.ai:51789/#focus')).toBe(true);
    expect(allows('https://accounts.google.com/o/oauth2/auth')).toBe(false);
    expect(allows('https://evil.example.com/')).toBe(false);
  });

  it('allows the OAuth round-trip when the hosts are allow-listed', () => {
    const oauth = [/^https:\/\/accounts\.google\.com$/, /^https:\/\/clerk\.moxxy\.ai$/];
    const appOrigins = [/^https:\/\/desktop\.moxxy\.ai:(?:51789|51790|51791|51792)$/];
    const { win, setUrl, allows } = fakeWindow('https://desktop.moxxy.ai:51789/');
    lockDownNavigation(win, { allowOriginPatterns: [...oauth, ...appOrigins] });

    // app → provider
    expect(allows('https://accounts.google.com/o/oauth2/auth?x=1')).toBe(true);
    // provider → FAPI callback (current origin is now Google's)
    setUrl('https://accounts.google.com/o/oauth2/auth?x=1');
    expect(allows('https://clerk.moxxy.ai/v1/oauth_callback?code=…')).toBe(true);
    // FAPI → back to the app: NOT same-origin with the current page, so the
    // serving origin must be allow-listed explicitly for the return leg.
    setUrl('https://clerk.moxxy.ai/v1/oauth_callback');
    expect(allows('https://desktop.moxxy.ai:51789/?__clerk_status=…')).toBe(true);
    // …and anything else stays blocked even with the allow-list installed.
    expect(allows('https://evil.example.com/')).toBe(false);
    expect(allows('not a url')).toBe(false);
  });
});

describe('external-url validation', () => {
  it('allows only http/https', () => {
    expect(isSafeExternalUrl('https://clerk.com')).toBe(true);
    expect(isSafeExternalUrl('http://localhost:3000')).toBe(true);
  });

  it('rejects RCE-adjacent schemes and garbage', () => {
    for (const bad of [
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/html,<script>',
      'vbscript:msgbox',
      'https://alice:secret@example.test/authorize',
      'not a url',
      '',
    ]) {
      expect(isSafeExternalUrl(bad)).toBe(false);
      expect(() => assertSafeExternalUrl(bad)).toThrow();
    }
  });
});

describe('which window.open targets go to the default browser', () => {
  const app = 'http://localhost:5173/index.html';

  it('opens web links', () => {
    expect(opensInBrowser('https://example.com/a', app)).toBe(true);
  });

  it("never hands the app's own pages to the OS browser (an emptied link resolves there)", () => {
    expect(opensInBrowser('http://localhost:5173/', app)).toBe(false);
    expect(opensInBrowser('http://localhost:5173/Users/me/clip.mp4', app)).toBe(false);
  });

  it('refuses unsafe schemes', () => {
    expect(opensInBrowser('file:///Users/me/clip.mp4', app)).toBe(false);
  });
});

describe('secret redaction', () => {
  it('scrubs api keys, bearer tokens, jwts, and KEY=value', () => {
    expect(redactSecrets('using sk-ABCD1234EFGH5678IJKL')).not.toContain('ABCD1234');
    expect(redactSecrets('Authorization: Bearer abcdef123456ghijkl')).not.toContain('abcdef123456');
    expect(redactSecrets('token eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9aaa')).toContain('«redacted»');
    expect(redactSecrets('OPENAI_API_KEY=sk-supersecretvalue')).not.toContain('supersecret');
  });

  it('leaves ordinary log lines intact', () => {
    const line = 'moxxy serve listening on ~/.moxxy/serve.sock';
    expect(redactSecrets(line)).toBe(line);
  });
});

// Live-key fixtures are assembled from parts so this file never contains a
// literal `pk_live_<body>` string — the release pipeline's `desktop-guard`
// greps the whole repo for exactly that to catch a committed production key.
// The body is base64('clerk.acme.com$'); it's a fixture host, not a real key.
const LIVE = ['pk', 'live', 'Y2xlcmsuYWNtZS5jb20k'].join('_');
const TEST = 'pk_test_YW1hemVkLWNvZC02Ny5jbGVyay5hY2NvdW50cy5kZXYk';

describe('clerk frontend-api host', () => {
  it('decodes the host a publishable key points at', () => {
    expect(clerkFrontendApiHost(LIVE)).toBe('clerk.acme.com');
    expect(clerkFrontendApiHost(TEST)).toBe('amazed-cod-67.clerk.accounts.dev');
  });

  it('returns null for missing / malformed keys', () => {
    for (const bad of [undefined, null, '', 'not-a-key', 'pk_live_', 'sk_live_abc', 'pk_live_!!!']) {
      expect(clerkFrontendApiHost(bad)).toBeNull();
    }
  });
});

describe('clerk account-portal host', () => {
  it('derives accounts.<domain> for a live key', () => {
    expect(clerkAccountPortalHost(LIVE)).toBe('accounts.acme.com');
  });

  it('derives the instance-specific development portal', () => {
    expect(clerkAccountPortalHost(TEST)).toBe('amazed-cod-67.accounts.dev');
  });

  it('returns null for missing / malformed keys', () => {
    for (const bad of [undefined, null, '', 'not-a-key', 'pk_live_!!!']) {
      expect(clerkAccountPortalHost(bad)).toBeNull();
    }
  });
});

describe('account-portal recovery net', () => {
  /** Minimal BrowserWindow stand-in: captures the navigation handlers and
   *  records loadURL calls so a test can replay post-OAuth landings. */
  function fakeWindow(): {
    win: BrowserWindow;
    navigate: (url: string) => void;
    navigateInPage: (url: string) => void;
    hasHandler: () => boolean;
    loads: string[];
  } {
    const loads: string[] = [];
    const handlers = new Map<string, (e: unknown, url: string) => void>();
    const wc = {
      on: (ev: string, fn: (e: unknown, url: string) => void) => {
        handlers.set(ev, fn);
      },
      loadURL: (url: string) => {
        loads.push(url);
        return Promise.resolve();
      },
    };
    return {
      win: { webContents: wc } as unknown as BrowserWindow,
      navigate: (url) => handlers.get('did-navigate')?.({}, url),
      navigateInPage: (url) => handlers.get('did-navigate-in-page')?.({}, url),
      hasHandler: () => handlers.has('did-navigate'),
      loads,
    };
  }

  const APP = 'https://desktop.moxxy.ai:51789/index.html';

  it('loads the app root back when the top frame lands on the portal', () => {
    const { win, navigate, loads } = fakeWindow();
    installAccountPortalRecovery(win, { portalHost: 'accounts.acme.com', appUrl: APP });
    navigate('https://accounts.acme.com/account');
    expect(loads).toEqual([APP]);
  });

  it('ignores every other host (no loop on the recovery load itself)', () => {
    const { win, navigate, loads } = fakeWindow();
    installAccountPortalRecovery(win, { portalHost: 'accounts.acme.com', appUrl: APP });
    navigate(APP); // the recovery load landing
    navigate('https://clerk.acme.com/v1/oauth_callback');
    navigate('https://accounts.google.com/o/oauth2/auth');
    navigate('not a url');
    expect(loads).toEqual([]);
  });

  it('leaves the portal /sign-in + /sign-up legs alone (they host the OAuth sso-callback that CREATES the account for a new user)', () => {
    const { win, navigate, loads } = fakeWindow();
    installAccountPortalRecovery(win, { portalHost: 'accounts.acme.com', appUrl: APP });
    navigate('https://accounts.acme.com/sign-in#/sso-callback?after_sign_in_url=https%3A%2F%2Fdesktop.moxxy.ai%3A51789%2F');
    navigate('https://accounts.acme.com/sign-in');
    navigate('https://accounts.acme.com/sign-up#/verify-email-address');
    expect(loads).toEqual([]);
  });

  it('still recovers from genuinely stranded portal pages', () => {
    const { win, navigate, loads } = fakeWindow();
    installAccountPortalRecovery(win, { portalHost: 'accounts.acme.com', appUrl: APP });
    navigate('https://accounts.acme.com/user'); // "My account"
    navigate('https://accounts.acme.com/');
    expect(loads).toEqual([APP, APP]);
  });

  it('is a no-op without a portal host (test key / no key)', () => {
    const { win, hasHandler } = fakeWindow();
    installAccountPortalRecovery(win, { portalHost: null, appUrl: APP });
    expect(hasHandler()).toBe(false);
  });

  it('recovers from an SPA (in-page) hop onto the portal profile page — the post-transfer stranding', () => {
    const { win, navigate, navigateInPage, loads } = fakeWindow();
    installAccountPortalRecovery(win, { portalHost: 'accounts.acme.com', appUrl: APP });
    // Full-page landing on the functional sso-callback leg: left to run.
    navigate('https://accounts.acme.com/sign-in#/sso-callback?after_sign_in_url=x');
    expect(loads).toEqual([]);
    // The portal SPA's router then PUSHES to /user — no did-navigate fires.
    navigateInPage('https://accounts.acme.com/user');
    expect(loads).toEqual([APP]);
  });

  it('recovers when the automatic sso-callback page dies (watchdog)', () => {
    vi.useFakeTimers();
    try {
      const { win, navigate, loads } = fakeWindow();
      installAccountPortalRecovery(win, {
        portalHost: 'accounts.acme.com',
        appUrl: APP,
        ssoCallbackTimeoutMs: 1000,
      });
      navigate('https://accounts.acme.com/sign-in#/sso-callback?after_sign_in_url=x');
      vi.advanceTimersByTime(999);
      expect(loads).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(loads).toEqual([APP]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('disarms the sso-callback watchdog once the flow moves on', () => {
    vi.useFakeTimers();
    try {
      const { win, navigate, loads } = fakeWindow();
      installAccountPortalRecovery(win, {
        portalHost: 'accounts.acme.com',
        appUrl: APP,
        ssoCallbackTimeoutMs: 1000,
      });
      navigate('https://accounts.acme.com/sign-in#/sso-callback?after_sign_in_url=x');
      navigate(APP); // the flow returned to the app on its own
      vi.advanceTimersByTime(60_000);
      expect(loads).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('puts no timer on interactive portal pages (sign-in form, verify-email)', () => {
    vi.useFakeTimers();
    try {
      const { win, navigate, navigateInPage, loads } = fakeWindow();
      installAccountPortalRecovery(win, {
        portalHost: 'accounts.acme.com',
        appUrl: APP,
        ssoCallbackTimeoutMs: 1000,
      });
      navigate('https://accounts.acme.com/sign-in');
      navigateInPage('https://accounts.acme.com/sign-up#/verify-email-address');
      vi.advanceTimersByTime(60_000);
      expect(loads).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('clerk CSP host sources', () => {

  it('adds the prod host + parent wildcard for a live key', () => {
    expect(clerkCspHostSources(LIVE)).toEqual([
      'https://clerk.acme.com',
      'https://*.acme.com',
    ]);
  });

  it('adds nothing for a test key (already in the static allow-list)', () => {
    expect(clerkCspHostSources(TEST)).toEqual([]);
  });

  it('adds nothing for a missing / malformed key', () => {
    expect(clerkCspHostSources(undefined)).toEqual([]);
    expect(clerkCspHostSources('garbage')).toEqual([]);
  });
});

describe('CSP injection gate', () => {
  type Details = { url: string; responseHeaders?: Record<string, string[]> };
  type Headers = Record<string, string[]> | undefined;

  /** Build a fake Session that captures the onHeadersReceived handler, then
   *  return a probe that runs it for a given URL and reports the resulting
   *  response headers (or null if no handler was registered — dev path). */
  function probe(opts: {
    isDev: boolean;
    clerkPublishableKey?: string | null;
    loopbackOrigin?: string | null;
  }): (url: string) => Headers | null {
    let handler:
      | ((details: Details, cb: (r: { responseHeaders?: Headers }) => void) => void)
      | undefined;
    const session = {
      webRequest: {
        onHeadersReceived: (cb: typeof handler) => {
          handler = cb;
        },
      },
    } as unknown as Session;
    installContentSecurityPolicy(session, opts);
    return (url: string) => {
      if (!handler) return null;
      let out: Headers;
      handler({ url, responseHeaders: { 'x-existing': ['1'] } }, (r) => {
        out = r.responseHeaders;
      });
      return out;
    };
  }

  const LOOPBACK = 'http://127.0.0.1:51789';

  it('injects CSP for file:// and the loopback origin', () => {
    const run = probe({ isDev: false, clerkPublishableKey: LIVE, loopbackOrigin: LOOPBACK });
    for (const url of ['file:///app/dist/index.html', `${LOOPBACK}/index.html`]) {
      const headers = run(url);
      const cspHeader = headers?.['Content-Security-Policy'];
      const csp = cspHeader?.[0] ?? '';
      expect(csp).toContain("default-src 'self'");
      // voice playback uses an app-created Blob URL. Keep this permission
      // media-only so Blob scripts, connections, and objects stay forbidden.
      expect(csp).toContain("media-src 'self' blob:");
      // A chat's pictures come from the app's own read-only scheme.
      expect(csp.split('; ').find(part => part.startsWith('img-src'))?.split(' ')).toContain('moxxy-app:');
      const scripts = csp.split('; ').find(part => part.startsWith('script-src'));
      expect(scripts).toContain('https://clerk.acme.com');
      expect(scripts?.split(' ').filter(source => source.includes('*'))).toEqual(['https://*.protect.clerk.com', 'https://*.js.stripe.com']);
      expect(csp.split('; ').find(part => part.startsWith('connect-src'))).toContain('https://*.protect.clerk.com:*');
      // the live-key prod host folds in
      expect(csp).toContain('https://clerk.acme.com');
    }
  });

  it('allows Stripe payment resources only in builds configured for Clerk', () => {
    const policy = (key?: string) =>
      probe({ isDev: false, clerkPublishableKey: key })('file:///app/index.html')?.['Content-Security-Policy']?.[0];
    expect(policy()).not.toContain('stripe.com');
    const directives = policy(LIVE)?.split('; ') ?? [];
    const sources = (directive: string) => directives.find(line => line.startsWith(directive))?.split(' ');
    expect(sources('script-src')).toContain('https://js.stripe.com');
    expect(sources('frame-src')).toEqual(expect.arrayContaining([
      'https://js.stripe.com', 'https://*.js.stripe.com', 'https://hooks.stripe.com',
    ]));
    expect(sources('connect-src')).toContain('https://api.stripe.com');
    expect(sources('script-src')).not.toContain('https://api.stripe.com');
  });

  it('passes third-party + OAuth-popup responses through untouched', () => {
    const run = probe({ isDev: false, clerkPublishableKey: LIVE, loopbackOrigin: LOOPBACK });
    for (const url of [
      'https://accounts.google.com/o/oauth2/v2/auth',
      'https://clerk.acme.com/v1/client',
      'http://127.0.0.1:9999/other-origin', // a DIFFERENT loopback port
    ]) {
      const headers = run(url);
      expect(headers?.['Content-Security-Policy']).toBeUndefined();
      expect(headers?.['x-existing']).toEqual(['1']);
    }
  });

  it('registers no handler in dev', () => {
    const run = probe({ isDev: true, clerkPublishableKey: LIVE, loopbackOrigin: LOOPBACK });
    expect(run('file:///x')).toBeNull();
  });

  it('still injects on file:// when no loopback origin (fallback path)', () => {
    const run = probe({ isDev: false, clerkPublishableKey: LIVE, loopbackOrigin: null });
    expect(run('file:///app/index.html')?.['Content-Security-Policy']).toBeDefined();
    expect(run(`${LOOPBACK}/index.html`)?.['Content-Security-Policy']).toBeUndefined();
  });
});
