import { spawn } from 'node:child_process';
import { windowsExplorer } from '@moxxy/sdk/server';

/**
 * Open a URL in the user's default browser. Platform-specific:
 *   macOS  → `open <url>`
 *   Linux  → `xdg-open <url>`
 *   Win32  → `explorer.exe <url>`
 *
 * Returns once the helper process is spawned — it does NOT wait for the
 * browser itself, since the user's flow continues asynchronously via
 * the OAuth callback. Failures fall back to returning the URL string
 * so the caller can print it for the user to paste manually.
 */
export async function openInBrowser(url: string): Promise<void> {
  const { cmd, args } = browserOpenCommand(url);
  await new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, {
      stdio: 'ignore',
      detached: true,
    });
    // Settle exactly once. An early spawn `error` rejects AND clears the pending
    // 50ms timer (else it would fire a stray resolve later and hold a live timer
    // handle on the event loop). After we've resolved, a LATE async spawn error
    // must NOT be left unhandled: an 'error' event with no listener is fatal in
    // Node (it re-throws as an uncaught exception). So we keep an error listener
    // attached for the child's whole lifetime — it rejects before settle, and
    // harmlessly swallows after.
    let settled = false;
    const onError = (err: Error): void => {
      if (settled) return; // post-resolve late error: swallow, never crash
      settled = true;
      clearTimeout(timer);
      reject(err);
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve();
    }, 50);
    // Don't let the 50ms settle-timer keep the process alive on its own.
    timer.unref?.();
    // `on` (not `once`): the listener stays for the child's lifetime so any late
    // 'error' is always handled (a listenerless 'error' would crash the process).
    child.on('error', onError);
    // `unref` so a misbehaving opener process can't keep the moxxy
    // process alive past its own lifetime.
    child.unref();
    // Resolve after spawn — we never want to wait for the browser to
    // close. A 50ms tick is enough to surface spawn-time errors.
  });
}

/**
 * Resolve the platform's "open this URL in the default browser" command.
 * Exported + `platform`-parameterized so each platform can be unit-tested
 * without actually spawning a browser.
 *
 * Windows deliberately launches Explorer directly rather than interpolating a
 * library-provided OAuth URL into `cmd.exe /c start`. `spawn` passes the URL as
 * one argv entry, so `&`, `|`, `<`, `>` and `^` remain URL data rather than
 * shell metacharacters.
 */
export function browserOpenCommand(
  url: string,
  platform: NodeJS.Platform = process.platform,
): { cmd: string; args: string[] } {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`refusing to open non-http OAuth URL: ${parsed.protocol}`);
  }
  if (platform === 'darwin') return { cmd: 'open', args: [url] };
  if (platform === 'win32') {
    return { cmd: windowsExplorer(), args: [url] };
  }
  // Linux + everything else assumes a Freedesktop-compliant `xdg-open`.
  return { cmd: 'xdg-open', args: [url] };
}
