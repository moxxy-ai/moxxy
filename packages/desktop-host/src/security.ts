/**
 * Security helpers for the Electron main process.
 *
 * The renderer is untrusted from the main process's point of view: a
 * single XSS (e.g. via rendered markdown) would otherwise inherit the
 * main process's filesystem + child-process authority. These helpers
 * gate the dangerous edges — IPC input validation, navigation lockdown,
 * a Clerk-compatible Content-Security-Policy, and secret redaction for
 * the diagnostics the renderer is allowed to see.
 */

import type { BrowserWindow, Session } from 'electron';

// ---- IPC input validation -------------------------------------------------

/**
 * Provider names are interpolated into vault key names
 * (`<PROVIDER>_API_KEY`) and passed as argv tokens to
 * `moxxy login <provider>`. Confine them to a strict
 * slug so a compromised renderer cannot inject a CLI flag (`--foo`),
 * traverse the vault namespace (`../`), or smuggle a path separator.
 */
const PROVIDER_NAME = /^[a-z][a-z0-9-]{0,63}$/;

export function isSafeProviderName(provider: string): boolean {
  return PROVIDER_NAME.test(provider);
}

export function assertSafeProviderName(provider: string): void {
  if (typeof provider !== 'string' || !PROVIDER_NAME.test(provider)) {
    throw new Error(`invalid provider name: ${JSON.stringify(provider)}`);
  }
}

/**
 * Only ever hand http/https URLs to the OS via `shell.openExternal`.
 * `file://`, `javascript:`, and custom-protocol URIs handed to the OS
 * shell are RCE-adjacent on Windows/macOS.
 */
export function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.username === '' &&
      parsed.password === ''
    );
  } catch {
    return false;
  }
}

/**
 * Whether a `window.open` target belongs in the user's default browser: a safe
 * web URL that is NOT one of the app's own pages. A link whose href was emptied
 * (e.g. a sanitized `file:` link) resolves to the app's own URL — handing that
 * to the OS browser opens the renderer there, without its preload.
 */
export function opensInBrowser(url: string, appUrl: string): boolean {
  return isSafeExternalUrl(url) && !sameOrigin(url, appUrl);
}

export function assertSafeExternalUrl(url: string): void {
  if (typeof url !== 'string' || !isSafeExternalUrl(url)) {
    throw new Error(`refusing to open unsafe external URL: ${JSON.stringify(url)}`);
  }
}

// ---- secret redaction -----------------------------------------------------

/**
 * Best-effort scrub of secrets from a runner log line before it crosses
 * the IPC boundary into the renderer (where it is shown in the
 * connection diagnostics). A plugin that accidentally echoes a key to
 * stdout must not leak it into untrusted renderer memory.
 */
const SECRET_PATTERNS: ReadonlyArray<RegExp> = [
  /\bsk-[A-Za-z0-9_-]{16,}/g, // OpenAI / Anthropic secret keys
  /\b[a-z]{2,4}_(?:live|test)_[A-Za-z0-9]{8,}/g, // Stripe/Clerk-style scoped keys
  /\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*/gi, // bearer tokens
  /\beyJ[A-Za-z0-9._-]{20,}/g, // JWTs
  /\b([A-Z0-9_]*(?:API[_-]?KEY|TOKEN|SECRET|PASSWORD|PASSPHRASE))\b\s*[=:]\s*\S+/gi, // KEY=value
];

export function redactSecrets(line: string): string {
  let out = line;
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, (_m, label?: string) =>
      label ? `${label}=«redacted»` : '«redacted»',
    );
  }
  return out;
}

// ---- navigation lockdown --------------------------------------------------

function sameOrigin(a: string, b: string): boolean {
  try {
    const ua = new URL(a);
    const ub = new URL(b);
    // file:// documents share an opaque origin; treat any file:// → file://
    // navigation (e.g. between bundled HTML entries) as same-origin.
    if (ua.protocol === 'file:' && ub.protocol === 'file:') return true;
    return ua.origin === ub.origin;
  } catch {
    return false;
  }
}

/**
 * Refuse to navigate the top frame away from the app's own origin and
 * (unless the window installs its own handler) deny `window.open`. An
 * XSS that tries to point the window at a remote page or spawn a
 * privileged popup is stopped here. Hash routing (`#focus`) is in-page
 * and unaffected.
 *
 * `allowOriginPatterns` punches a deliberate, narrow hole for the Clerk
 * OAuth flow: clerk-js's prebuilt sign-in buttons run the provider flow as
 * a TOP-FRAME redirect (`window.location = accounts.google.com…`), not a
 * popup — with a blanket deny the click silently no-ops (eternal button
 * spinner; the original packaged-app sign-in bug). The main window passes
 * its OAuth host patterns + its own serving origins, so the frame may
 * round-trip app → provider → Clerk FAPI → back to the app, and nothing
 * else. Windows that never sign in (focus widget) pass none and keep the
 * blanket deny.
 */
/**
 * Web preferences forced onto every `<webview>` this window is allowed to
 * attach. The renderer asks for a webview; it does NOT get to say how
 * privileged that webview is — main overwrites the whole security-relevant
 * surface here, so a compromised renderer cannot request a preload of its
 * choosing, node integration, or a shared session.
 *
 * This mirrors what the Codex app does with the same Electron primitive, and
 * it is the reason a controlled attach is safer than it first looks: the
 * dangerous part of `<webview>` is the preferences, and the preferences are
 * not the renderer's to set.
 */
function hardenWebviewPreferences(params: {
  preload?: string;
  nodeIntegration?: boolean;
  nodeIntegrationInSubFrames?: boolean;
  webPreferences?: Record<string, unknown>;
  partition?: string;
}, partition: string, preload: string | undefined): void {
  params.nodeIntegration = false;
  params.nodeIntegrationInSubFrames = false;
  // Only the preload main chose, or none at all.
  if (preload) params.preload = preload;
  else delete params.preload;
  params.partition = partition;
  params.webPreferences = {
    ...(params.webPreferences ?? {}),
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    webSecurity: true,
    allowRunningInsecureContent: false,
    // A page inside the agent's browser must not itself embed webviews.
    webviewTag: false,
    plugins: false,
    experimentalFeatures: false,
  };
}

export function lockDownNavigation(
  win: BrowserWindow,
  opts: {
    readonly keepWindowOpenHandler?: boolean;
    /** Origins (matched as `URL.origin`) the top frame MAY navigate to. */
    readonly allowOriginPatterns?: ReadonlyArray<RegExp>;
    /**
     * Permit `<webview>` attachment on this window, on main's terms.
     *
     * Off by default, so every window keeps the blanket deny. The agent's
     * browser pane turns it on: the page has to live in a real Chromium view
     * composited by this window (that is the whole point — no screenshot
     * pipeline), and the only way to get one is to let the renderer attach it.
     * What makes that safe is that main rewrites every security-relevant
     * preference at attach time (see {@link hardenWebviewPreferences}) rather
     * than trusting what the renderer asked for.
     */
    readonly webviewAttach?: {
      /** Session partition forced onto every attached webview. */
      readonly partition: string;
      /** Absolute path to the only preload permitted, if any. */
      readonly preload?: string;
    };
  } = {},
): void {
  const wc = win.webContents;
  const allowed = opts.allowOriginPatterns ?? [];
  const guard = (event: { preventDefault: () => void }, url: string): void => {
    if (sameOrigin(url, wc.getURL())) return;
    let origin: string;
    try {
      origin = new URL(url).origin;
    } catch {
      event.preventDefault();
      return;
    }
    if (allowed.some((re) => re.test(origin))) return;
    event.preventDefault();
  };
  wc.on('will-navigate', guard);
  wc.on('will-redirect', guard);
  const attach = opts.webviewAttach;
  if (attach) {
    wc.on('will-attach-webview', (_event, webPreferences, params) => {
      // Main decides the privileges, not the renderer. Both objects are
      // mutated in place — that is Electron's contract for this event.
      hardenWebviewPreferences(
        params as unknown as Parameters<typeof hardenWebviewPreferences>[0],
        attach.partition,
        attach.preload,
      );
      Object.assign(webPreferences, {
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        plugins: false,
        experimentalFeatures: false,
        ...(attach.preload ? { preload: attach.preload } : { preload: undefined }),
      });
    });
  } else {
    wc.on('will-attach-webview', (event) => event.preventDefault());
  }
  if (!opts.keepWindowOpenHandler) {
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  }
}

// ---- Clerk Frontend API host ----------------------------------------------

/**
 * Decode the Frontend API host a Clerk publishable key points at.
 *
 * A publishable key is `pk_test_` / `pk_live_` followed by the base64 of
 * `<frontend-api-host>$` — e.g. the public dev key decodes to
 * `amazed-cod-67.clerk.accounts.dev`, and a production `pk_live_` key
 * decodes to the instance's OWN domain (e.g. `clerk.acme.com`). clerk-js
 * is then loaded FROM that host (`https://<host>/npm/@clerk/clerk-js…`) and
 * all its API calls go there too. So the host the CSP / OAuth allow-list
 * must permit is encoded in the key itself — there is no fixed prod domain.
 *
 * Returns null for a missing or malformed key (caller falls back to the
 * static *.clerk.accounts.dev / *.clerk.com allow-list, which is all a
 * test key ever needs).
 */
export function clerkFrontendApiHost(publishableKey?: string | null): string | null {
  if (typeof publishableKey !== 'string') return null;
  const m = /^pk_(?:test|live)_([A-Za-z0-9+/=_-]+)$/.exec(publishableKey.trim());
  const body = m?.[1];
  if (!body) return null;
  let decoded: string;
  try {
    decoded = Buffer.from(body, 'base64').toString('utf8');
  } catch {
    return null;
  }
  // The encoded value is the host with a trailing `$` delimiter. Guard that
  // what we decoded is a plain dotted hostname so a corrupt key can't smuggle
  // arbitrary CSP source tokens (spaces, schemes, paths) into the header.
  const host = trimTrailing(decoded, '$');
  return /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(host) ? host : null;
}

function trimTrailing(value: string, char: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === char) end -= 1;
  return value.slice(0, end);
}

/**
 * The hosted Account Portal host of a `pk_live_` Clerk instance —
 * `accounts.<domain>` next to its `clerk.<domain>` Frontend API host. After
 * an OAuth code exchange, Clerk's FAPI falls back to redirecting THERE when
 * the flow carries no usable `redirect_url` — which strands the desktop
 * window on a page that isn't the app. The main process watches for a
 * top-frame landing on this host and recovers back to the app root (see
 * {@link installAccountPortalRecovery}).
 *
 * A development instance uses its own <slug>.accounts.dev portal.
 */
export function clerkAccountPortalHost(publishableKey?: string | null): string | null {
  const host = clerkFrontendApiHost(publishableKey);
  if (!host) return null;
  if (host.endsWith('.clerk.accounts.dev')) return host.replace('.clerk.accounts.dev', '.accounts.dev');
  if (host.endsWith('.clerk.com')) return null;
  const parent = host.split('.').slice(1).join('.');
  // Same registrable-parent guard as the CSP sources — never a bare TLD.
  if (parent.split('.').length < 2) return null;
  return `accounts.${parent}`;
}

/**
 * Is a top-frame landing on the Account Portal a STRANDING (recover to the
 * app) or a FUNCTIONAL leg of an auth flow (leave it alone)?
 *
 * The portal's `/sign-in` + `/sign-up` pages are load-bearing: clerk-js's
 * modal (virtual-routing) OAuth flow builds its callback URL on the portal's
 * sign-in page (`accounts.<domain>/sign-in#/sso-callback?...`), and for a
 * NEW user it is that page's JS which converts the failed sign-in into a
 * sign-up (`signUp.create({ transfer: true })`) and only then redirects back
 * to the app. Yanking the window off those paths kills account creation —
 * the sign-in attempt dangles and the next modal open shows "External
 * account not found". Every other portal page (`/user` "My account", portal
 * home, …) is a dead end for the desktop and gets recovered.
 */
export function isStrandedPortalUrl(url: string, portalHost: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.hostname !== portalHost) return false;
  const path = parsed.pathname;
  return !(path.startsWith('/sign-in') || path.startsWith('/sign-up'));
}

/**
 * How long the portal's automatic `#/sso-callback` page may hold the top
 * frame before the net declares it dead and recovers to the app. That page is
 * a spinner running clerk-js's transfer (`signUp.create({transfer: true})`) —
 * normally seconds; the budget is generous enough for a slow network plus an
 * interactive Turnstile challenge, because recovering early would abort a
 * transfer that was still going to finish. After recovery the app's boot
 * sweep (`OAuthTransferBridge`) completes the dangling transfer in-app, so a
 * dead callback page no longer needs an app restart to get signed in.
 */
const SSO_CALLBACK_TIMEOUT_MS = 30_000;

/**
 * Recovery net for the OAuth return leg: if the top frame lands STRANDED on
 * the Clerk hosted Account Portal instead of back in the app (see
 * {@link isStrandedPortalUrl} — the functional `/sign-in` + `/sign-up` legs
 * are deliberately left to run), load the app root. The lockdown's
 * parent-domain wildcard legitimately allows that host (it's on the FAPI
 * round-trip path), so this does NOT widen the navigation allow-list — it
 * only adds a way back when Clerk's fallback redirect picks the portal over
 * the app. Loop-safe: it only fires for the portal host, and `appUrl` is on
 * a different host, so the recovery load can't re-trigger it.
 *
 * Listens to BOTH full loads (`did-navigate`) and in-page navigations
 * (`did-navigate-in-page`): the portal is an SPA, and the stranding users
 * actually hit is its post-transfer client-side router push from
 * `/sign-in#/sso-callback` to the `/user` profile page — a pushState hop
 * `did-navigate` never reports.
 *
 * The functional legs additionally get a watchdog on the automatic
 * `#/sso-callback` step (see {@link SSO_CALLBACK_TIMEOUT_MS}): if its JS
 * dies, the window would otherwise sit on a blank portal page forever.
 * Interactive portal pages (sign-in form, verify-email-address) are never
 * put on a timer — a user mid-typing must not be yanked.
 */
export function installAccountPortalRecovery(
  win: BrowserWindow,
  opts: {
    /** From {@link clerkAccountPortalHost}; null/undefined disables the net. */
    readonly portalHost: string | null | undefined;
    /** The app root the window was originally loaded from. */
    readonly appUrl: string;
    /** Test seam for the sso-callback watchdog. */
    readonly ssoCallbackTimeoutMs?: number;
  },
): void {
  const { portalHost, appUrl } = opts;
  if (!portalHost) return;
  const timeoutMs = opts.ssoCallbackTimeoutMs ?? SSO_CALLBACK_TIMEOUT_MS;
  const wc = win.webContents;
  let watchdog: ReturnType<typeof setTimeout> | null = null;
  const disarm = (): void => {
    if (watchdog) {
      clearTimeout(watchdog);
      watchdog = null;
    }
  };
  const recover = (): void => {
    try {
      void Promise.resolve(wc.loadURL(appUrl)).catch(() => {
        /* window may be tearing down — nothing to recover */
      });
    } catch {
      /* webContents destroyed — nothing to recover */
    }
  };
  const onLanding = (url: string): void => {
    disarm(); // any navigation supersedes a pending sso-callback deadline
    if (url === appUrl) return;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return;
    }
    if (parsed.hostname !== portalHost) return;
    if (isStrandedPortalUrl(url, portalHost)) {
      recover();
      return;
    }
    if (parsed.hash.startsWith('#/sso-callback')) {
      watchdog = setTimeout(() => {
        watchdog = null;
        recover();
      }, timeoutMs);
    }
  };
  wc.on('did-navigate', (_event, url) => onLanding(url));
  wc.on('did-navigate-in-page', (_event, url) => onLanding(url));
  wc.on('destroyed', disarm);
}

/**
 * CSP host-source tokens a Clerk instance needs beyond the static
 * `*.clerk.accounts.dev` / `*.clerk.com` entries: the exact prod Frontend
 * API host plus a wildcard on its parent domain (so the instance's own
 * `accounts.` / `img.` / `clerk.` subdomains are all covered). Empty for a
 * missing/malformed key, and empty for a test key whose host is already in
 * the static list — only a `pk_live_` instance on its own domain adds anything.
 */
export function clerkCspHostSources(publishableKey?: string | null): string[] {
  const host = clerkFrontendApiHost(publishableKey);
  if (!host) return [];
  if (host.endsWith('.clerk.accounts.dev') || host.endsWith('.clerk.com')) return [];
  const sources = [`https://${host}`];
  const parent = host.split('.').slice(1).join('.');
  // Only wildcard a real registrable parent (≥ 2 labels) — never a bare TLD.
  if (parent.split('.').length >= 2) sources.push(`https://*.${parent}`);
  return sources;
}

// ---- Content-Security-Policy ----------------------------------------------

/**
 * Clerk-compatible CSP for the packaged app. Scripts stay strict
 * (`'self'` + the Clerk/Cloudflare-Turnstile origins clerk-js needs —
 * no `'unsafe-inline'`/`'unsafe-eval'` because the bundle ships only
 * external module scripts). `'wasm-unsafe-eval'` is the ONE narrow
 * exception: it permits WebAssembly compilation (and nothing else — it does
 * NOT re-enable `eval`/`new Function`), which onnxruntime-web needs to run the
 * anonymizer's on-device NER model in a worker. Styles allow `'unsafe-inline'`
 * because the UI uses inline style objects + the splash `<style>` block +
 * Google Fonts. `extraClerkHosts` are the prod Frontend API sources derived
 * from the publishable key (see {@link clerkCspHostSources}); empty for test
 * keys.
 *
 * The anonymizer's NER worker loads onnxruntime-web's WASM artifacts
 * (`ort-wasm-simd-threaded.asyncify.{mjs,wasm}`) — the `.mjs` glue is a dynamic
 * module `import()` and the `.wasm` is fetch-compiled. Both ride entirely on
 * `'self'`: we ship them in the app shell at `/ort/` (served from the renderer's
 * own origin — see `electron.vite.config.ts`'s `ortWasmAssets` plugin and the
 * worker's `wasmPaths`), NOT from a CDN. So `script-src 'self'` covers the glue
 * import, `worker-src 'self'` covers the worker, and `connect-src 'self'` +
 * `'wasm-unsafe-eval'` cover the binary's fetch + compile — no extra origin and
 * no CDN (e.g. jsdelivr) is ever permitted.
 *
 * `connect-src` additionally allows the `moxxy-app:` scheme: the anonymizer's
 * renderer worker fetches its locally installed model files over
 * `moxxy-app://assets/<appId>/...`. That scheme is served by a confined,
 * GET/HEAD-only handler that reads files under `userData/moxxy-apps` and reaches
 * NO network host (see {@link ../apps/assets-protocol.ts}) — so it enables zero
 * network egress and the anonymizer's offline guarantee at use time still holds.
 * It is deliberately NOT a real http(s) host: `connect-src` is not widened.
 * `img-src` allows the scheme too: a chat's pictures are drawn from
 * `moxxy-app://chat-media/...`, read-only and only those the chat holds
 * (see {@link ../chat-media/serve.ts}).
 * Voice playback uses short, renderer-created Blob URLs for synthesized audio.
 * `media-src` therefore permits only the app origin and `blob:`; the allowance
 * does not extend to scripts, workers, connections, objects, or remote media.
 */
function buildCspDirectives(extraClerkHosts: readonly string[], clerkHost?: string | null): string {
  // Clerk's personal billing screen embeds Stripe.js and its payment authentication frames.
  const stripeJs = clerkHost ? ' https://js.stripe.com https://*.js.stripe.com' : '';
  const scriptHost = clerkHost ? ` https://${clerkHost}` : '';
  const extra = extraClerkHosts.length ? ` ${extraClerkHosts.join(' ')}` : '';
  return [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval'${clerkHost ? ' https://*.protect.clerk.com' : ''} https://challenges.cloudflare.com${scriptHost}${stripeJs}`,
    // No font CDN in either directive: the renderer bundles no webfont and the
    // type stacks resolve to installed system faces, so `fonts.googleapis.com`
    // (style-src) and `fonts.gstatic.com` (font-src) are gone. Two fewer remote
    // origins that could serve the renderer a stylesheet or a font.
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: moxxy-app: https://img.clerk.com https://*.clerk.com${extra}`,
    "font-src 'self' data:",
    "media-src 'self' blob:",
    // challenges.cloudflare.com: Clerk's bot-protection (Turnstile) runs on
    // sign-up — Clerk's documented CSP needs it in connect-src too, not just
    // script/frame-src, or the captcha can fail and sign-up dead-ends.
    // moxxy-app:: the anonymizer worker's local-only model fetches (above).
    `connect-src 'self' moxxy-app:${clerkHost ? ' https://*.protect.clerk.com:* https://api.stripe.com' : ''} https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com${extra}`,
    "worker-src 'self' blob:",
    // `blob:` lets the Files viewer render a PDF in an <iframe> via Chromium's
    // built-in PDF viewer (the bytes are an app-created same-origin Blob URL).
    `frame-src 'self' blob:${stripeJs}${clerkHost ? ' https://hooks.stripe.com' : ''} https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com${extra}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/**
 * Inject the CSP onto the app's OWN document responses only — either the
 * `file://` bundle (legacy / fallback path) or the loopback origin the
 * renderer is now served from (`http://127.0.0.1:<port>`, see
 * {@link ./loopback-server.ts}). Third-party responses (the Clerk CDN,
 * Google Fonts, and especially the OAuth popups that load
 * accounts.google.com / github.com) are left untouched — slapping our CSP
 * on them would break sign-in. Dev is skipped entirely: Vite's HMR needs
 * `'unsafe-eval'` + ws: and a strict policy would break the dev server.
 *
 * `clerkPublishableKey` is the renderer's `VITE_CLERK_PUBLISHABLE_KEY`. A
 * `pk_live_` key serves clerk-js from the instance's OWN domain, which the
 * static dev/test hosts don't cover — so without folding that host in here
 * the prod clerk-js script is CSP-blocked and `clerk.openSignIn()` silently
 * renders no modal. Test/absent keys add nothing (the static list suffices).
 *
 * `loopbackOrigin` is the origin of the in-app static server (or null when
 * the app fell back to `file://`). Under the loopback origin, `'self'` in
 * the directives resolves to `http://127.0.0.1:<port>` — exactly the app's
 * own scripts/styles served from `dist/`.
 */
export function installContentSecurityPolicy(
  session: Session,
  opts: {
    readonly isDev: boolean;
    readonly clerkPublishableKey?: string | null;
    readonly loopbackOrigin?: string | null;
  },
): void {
  if (opts.isDev) return;
  const directives = buildCspDirectives(clerkCspHostSources(opts.clerkPublishableKey), clerkFrontendApiHost(opts.clerkPublishableKey));
  const loopbackOrigin = opts.loopbackOrigin ?? null;
  const isOwnDocument = (url: string): boolean =>
    url.startsWith('file://') || (!!loopbackOrigin && url.startsWith(`${loopbackOrigin}/`));
  session.webRequest.onHeadersReceived((details, callback) => {
    if (!isOwnDocument(details.url)) {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [directives],
      },
    });
  });
}

/**
 * Let the renderer capture the microphone for voice input.
 *
 * The renderer is a Chromium page, so `getUserMedia` needs the web-layer
 * `media` permission AND, on macOS, OS-level microphone access (TCC). The
 * macOS trap: without this, `getUserMedia` does NOT reject — it resolves with a
 * SILENT stream, so recordings transcribe to empty text and the UI shows a
 * misleading "No speech detected" (an auth failure would instead throw). On
 * macOS we ask the OS for mic access via the injected `askForMicAccess`
 * (the caller wires `systemPreferences.askForMediaAccess('microphone')` — kept
 * OUT of this module so the pure security helpers don't drag the electron
 * runtime into unit tests) and grant from its result; this also requires
 * `NSMicrophoneUsageDescription` in Info.plist (package.json#build.mac.extendInfo)
 * and, on a hardened-runtime signed build, the
 * `com.apple.security.device.audio-input` entitlement. Other platforms grant the
 * media request directly. Non-media requests keep the prior allow-by-default
 * behaviour.
 */
export interface MediaPermissionDeps {
  /** macOS only: request OS-level microphone access (returns granted?). Omit
   *  elsewhere — the media request is then granted directly. */
  readonly askForMicAccess?: () => Promise<boolean>;
}

export function installMediaPermissions(session: Session, deps: MediaPermissionDeps = {}): void {
  session.setPermissionRequestHandler((_wc, permission, callback) => {
    // getUserMedia surfaces as the `media` permission in the request handler
    // (`audioCapture`/`videoCapture` only appear in the check handler below).
    if (permission === 'media') {
      if (deps.askForMicAccess) {
        // Triggers the macOS mic prompt (first run) and reflects the user's
        // System Settings → Privacy → Microphone choice thereafter.
        void deps
          .askForMicAccess()
          .then((granted) => callback(granted))
          .catch(() => callback(false));
        return;
      }
      callback(true);
      return;
    }
    // Preserve Electron's prior default (no handler ⇒ grant) for the rest.
    callback(true);
  });
  // Chromium also CHECKS permission synchronously before requesting it; approve
  // so getUserMedia isn't short-circuited before the request handler runs.
  session.setPermissionCheckHandler(() => true);
}
