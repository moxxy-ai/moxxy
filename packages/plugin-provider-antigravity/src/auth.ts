import { createInterface } from 'node:readline';
import type { ProviderAuthContext } from '@moxxy/sdk';
import { discover, outsideWorkspace, SignInRequired, startCli } from './connection.js';
import { authorizationUrl, loginCode } from './login.js';

export async function status() {
  try {
    await discover();
    return { authState: 'signed-in', accountId: null };
  } catch (error) {
    if (error instanceof SignInRequired) return { authState: 'signed-out', message: error.message };
    return { authState: 'unavailable', message: error instanceof Error ? error.message : 'Cannot check Antigravity.' };
  }
}

export async function login(ctx: ProviderAuthContext) {
  const prompt = ctx.prompt;
  if (!prompt) throw new Error('Run agy acp --login in your terminal, then reconnect Google in Moxxy.');
  await outsideWorkspace(async (cwd) => {
    const child = startCli(['acp', '--login'], cwd);
    child.stderr.resume();
    const timer = setTimeout(child.close, 300000);
    try {
      for await (const line of createInterface({ input: child.readable })) {
        const url = authorizationUrl(line.trim());
        if (!url) continue;
        if (ctx.onAuthUrl) ctx.onAuthUrl(url.href);
        else ctx.write('Open this link to sign in with Google:\n' + url.href + '\n');
        const answer = await Promise.race([
          prompt('Paste the authorization code or the complete return URL from Google', { mask: true }),
          child.closed.then(() => ''),
        ]);
        const code = loginCode(url, answer.trim());
        if (!code) throw new Error('Google sign-in cancelled or the code did not match this request.');
        child.writable.end(code + '\n');
        if (!(await child.closed)) throw new Error('Google sign-in failed. Request a new code and try again.');
        return;
      }
      throw new Error('Antigravity did not provide a Google sign-in link. Try agy acp --login in a terminal.');
    } finally {
      clearTimeout(timer);
      child.close();
    }
  });
  await discover();
  return {};
}

export async function logout() {
  return outsideWorkspace(async (cwd) => {
    const child = startCli(['logout'], cwd);
    child.writable.end();
    child.readable.resume();
    child.stderr.resume();
    const timer = setTimeout(child.close, 15000);
    try {
      if (!(await child.closed)) throw new Error('Antigravity could not sign out. Try agy logout in a terminal.');
      return true;
    } finally {
      clearTimeout(timer);
    }
  });
}
