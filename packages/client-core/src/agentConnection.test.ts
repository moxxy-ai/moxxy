import { describe, expect, it } from 'vitest';
import type { AgentCliReport } from '@moxxy/sdk';
import type { ProviderEntry } from '@moxxy/desktop-ipc-contract';
import { agentConnectionView, isProviderChecking, isProviderConnected, type AgentCliJob } from './agentConnection.js';

const report = (over: Partial<AgentCliReport> = {}): AgentCliReport => ({
  state: 'current',
  command: 'codex',
  installed: '0.162.1',
  latest: '0.162.1',
  minimum: '0.155.1',
  checkedAt: 1,
  signedIn: true,
  account: 'ada@example.com',
  ...over,
});

const entry = (agentCli?: AgentCliReport, over: Partial<ProviderEntry> = {}): ProviderEntry => ({
  name: 'codex-agent',
  agentName: 'Codex',
  ready: true,
  enabled: true,
  active: false,
  authKind: 'oauth',
  kind: 'builtin',
  keyName: 'CODEX_AGENT_API_KEY',
  ...(agentCli ? { agentCli } : {}),
  ...over,
});

const view = (e: ProviderEntry, job: AgentCliJob | null = null, checking = false) => agentConnectionView(e, { job, checking });

describe('an agent connection row', () => {
  it('is connected, naming the account, when the CLI is current and signed in', () => {
    expect(view(entry(report()))).toMatchObject({
      state: 'connected',
      detail: 'ada@example.com · Codex 0.162.1',
      action: null,
    });
  });

  it('asks to sign in when the agent is signed out', () => {
    expect(view(entry(report({ signedIn: false, account: null }), { ready: false }))).toMatchObject({
      state: 'not-connected',
      action: 'sign-in',
    });
  });

  it('offers to install a missing CLI', () => {
    expect(view(entry(report({ state: 'missing', installed: null })))).toMatchObject({
      state: 'not-installed',
      detail: 'Codex is not installed on this computer',
      action: 'install',
    });
  });

  it('shows how far an install got, in words of its own rather than the installer’s, and why it failed', () => {
    const missing = entry(report({ state: 'missing', installed: null }));
    expect(view(missing, { action: 'install', running: true, line: '#### 40.0%', fraction: 0.4, error: null })).toMatchObject({
      state: 'installing',
      detail: 'This usually takes about a minute.',
      progress: 0.4,
      action: null,
    });
    expect(view(missing, { action: 'install', running: true, line: 'Checking', fraction: 1, error: null })).toMatchObject({
      state: 'installing',
      detail: 'Almost done…',
    });
    expect(view(missing, { action: 'install', running: false, line: null, fraction: null, error: 'curl: (6) Could not resolve host' })).toMatchObject({
      state: 'install-failed',
      detail: 'curl: (6) Could not resolve host',
      details: null,
      action: 'install',
    });
    const plain = "Codex's installer stopped before it finished. Check the internet connection and try again.";
    expect(view(missing, { action: 'install', running: false, line: null, fraction: null, error: plain, details: 'curl: (6) Could not resolve host' })).toMatchObject({
      state: 'install-failed',
      detail: plain,
      details: 'curl: (6) Could not resolve host',
    });
  });

  it('says when an update is required, before anything else about it', () => {
    expect(view(entry(report({ state: 'update-required', installed: '0.150.0', signedIn: false })))).toMatchObject({
      state: 'update-required',
      detail: 'Codex 0.150.0 is older than Moxxy works with — update it to 0.155.1 or newer',
      action: 'update',
    });
  });

  it('keeps the manual update instructions without offering an action the installer refuses', () => {
    const manualUpdate = 'update it through its original installer';
    const cli = report({ command: 'agy', state: 'update-available', installed: '1.5.29', latest: '1.5.30', manualUpdate });
    const row = view(entry(cli, { name: 'antigravity', agentName: 'Google Antigravity' }));
    expect(row.detail).toContain(manualUpdate);
    expect(row).toMatchObject({ state: 'update-available', action: null });
  });

  it('offers no update of a CLI inside an app, which the app updates', () => {
    const inside = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex';

    expect(view(entry(report({ state: 'update-required', installed: '0.150.0', path: inside, origin: 'app' })))).toMatchObject({
      state: 'update-required',
      detail: `Codex 0.150.0 at ${inside} is older than Moxxy works with — it is part of ChatGPT.app, which updates it`,
      action: null,
    });
    expect(view(entry(report({ state: 'update-available', installed: '0.155.1', path: inside, origin: 'app' })))).toMatchObject({ state: 'connected', action: null });
  });

  it('does not offer an update for a launcher pointing into an app', () => {
    const cli = report({ state: 'update-available', path: '/Users/me/bin/codex', origin: 'app', installed: '0.155.1' });
    expect(view(entry(cli))).toMatchObject({ state: 'connected', action: null });
  });

  it('offers an update the vendor published', () => {
    expect(view(entry(report({ state: 'update-available', installed: '0.155.1' })))).toMatchObject({
      state: 'update-available',
      detail: 'ada@example.com · Codex 0.162.1 is out — you have 0.155.1',
      action: 'update',
    });
  });

  it('shows a held-back update as nothing to do, and stays usable', () => {
    const held = entry(report({ installed: '0.162.1', knownIssue: { version: '0.170.0', reason: 'Does not answer in Moxxy' } }));
    expect(view(held)).toMatchObject({ state: 'connected', detail: 'ada@example.com · Codex 0.162.1', action: null });
    expect(isProviderConnected(held)).toBe(true);
  });

  it('says the installed one may not work well, offering nothing, and stays usable', () => {
    const broken = entry(report({ installed: '0.170.0', latest: '0.170.0', knownIssue: { version: '0.170.0', reason: 'Does not answer in Moxxy' } }));
    expect(view(broken)).toMatchObject({
      state: 'connected',
      detail: 'ada@example.com · Codex 0.170.0 may not work well with Moxxy: Does not answer in Moxxy. A fixed version is on the way',
      action: null,
    });
    expect(isProviderConnected(broken)).toBe(true);
  });

  it('offers no update of a CLI too old while the newest is held back', () => {
    const knownIssue = { version: '0.170.0', reason: 'Does not answer in Moxxy' };
    expect(view(entry(report({ state: 'update-required', installed: '0.150.0', latest: '0.150.0', knownIssue })))).toMatchObject({
      state: 'update-required',
      action: null,
    });
  });

  it('is checking until the first check ends, and while asked to check again', () => {
    expect(view(entry())).toMatchObject({ state: 'checking', action: null });
    expect(view(entry(report()), null, true)).toMatchObject({ state: 'checking' });
  });

  it('is unavailable when the CLI is there but says no version', () => {
    expect(view(entry(report({ state: 'unknown', installed: null })))).toMatchObject({
      state: 'unavailable',
      detail: "Codex is installed, but Moxxy could not read its version",
      action: 'check',
    });
  });

  it('offers what brings back an agent that is there and does not start', () => {
    const broken = (over: Partial<AgentCliReport>) => entry(report({ state: 'unknown', installed: null, signedIn: undefined, account: null, path: '/tools/codex', ...over }));

    expect(view(broken({ repair: 'update' }))).toMatchObject({ state: 'unavailable', action: 'update', detail: 'Codex at /tools/codex does not start — update it to put it right' });
    expect(view(broken({ repair: 'install' }))).toMatchObject({ state: 'unavailable', action: 'install', detail: 'Codex at /tools/codex does not start — install it again' });
    // Once the person has done it, Moxxy looks again.
    expect(view(broken({ repair: 'by-hand', manualUpdate: 'update it with mise' }))).toMatchObject({ state: 'unavailable', action: 'check', detail: 'Codex at /tools/codex does not start — update it with mise' });
  });

  it('keeps how an update or an install of such an agent ended', () => {
    const broken = (repair: 'update' | 'install') => entry(report({ state: 'unknown', installed: null, path: '/tools/codex', repair }));
    const job: AgentCliJob = { action: 'update', retry: 'update', running: false, line: null, fraction: null, error: 'Codex does not start after the update; update it again.', note: null };

    expect(view(broken('update'), job)).toMatchObject({ action: 'update', detail: job.error });
    expect(view(broken('install'), { ...job, retry: 'install', error: 'Codex no longer runs after the update; install it again.' })).toMatchObject({ action: 'install', detail: expect.stringContaining('install it again') });
    expect(view(broken('install'), { ...job, action: 'install', retry: 'install', error: 'Offline', details: 'curl: (6)' })).toMatchObject({ state: 'install-failed', action: 'install', detail: 'Offline', details: 'curl: (6)' });
  });

  it('replaces a previous update result with the new instructions when the owner changes', () => {
    const managed = entry(report({ state: 'update-required', installed: '0.150.0', origin: 'app', manualUpdate: 'Update ChatGPT.app' }));
    const job: AgentCliJob = { action: 'update', retry: 'update', running: false, line: null, fraction: null, error: null, note: 'Still on the old version' };
    expect(view(managed, job)).toMatchObject({ action: null, detail: expect.stringContaining('Update ChatGPT.app') });
    expect(view(entry(report({ state: 'unknown', installed: null })), { ...job, error: 'Offline', note: null })).toMatchObject({
      action: 'check', detail: expect.stringContaining('could not read its version'),
    });
  });

  it('keeps the update after a failed update, saying why it failed', () => {
    const outdated = entry(report({ state: 'update-available', installed: '0.155.1' }));
    expect(view(outdated, { action: 'update', running: false, line: null, fraction: null, error: 'Wait until the running turns end' })).toMatchObject({
      state: 'update-available',
      detail: 'Wait until the running turns end',
      action: 'update',
    });
  });
});

describe('whether a provider can be picked', () => {
  const api = (over: Partial<ProviderEntry> = {}): ProviderEntry => ({
    name: 'openai',
    ready: true,
    enabled: true,
    active: false,
    authKind: 'api-key',
    kind: 'builtin',
    keyName: 'OPENAI_API_KEY',
    ...over,
  });

  it('takes a provider whose credentials resolved', () => {
    expect(isProviderConnected(api())).toBe(true);
  });

  it('takes an agent as soon as it says it is signed in, before its CLI is looked at', () => {
    expect(isProviderConnected(entry())).toBe(true);
    expect(isProviderConnected(entry(undefined, { ready: false }))).toBe(false);
  });

  it('leaves out a provider with no key, and one turned off', () => {
    expect(isProviderConnected(api({ ready: false }))).toBe(false);
    expect(isProviderConnected(api({ enabled: false }))).toBe(false);
  });

  it('leaves out a local server that does not answer, though it is configured', () => {
    expect(isProviderConnected(api({ name: 'local', connected: false }))).toBe(false);
    expect(isProviderConnected(api({ name: 'local', connected: true }))).toBe(true);
  });

  it('takes an agent that is installed and signed in, also with an update waiting', () => {
    expect(isProviderConnected(entry(report()))).toBe(true);
    expect(isProviderConnected(entry(report({ state: 'update-available', latest: '0.163.0' })))).toBe(true);
  });

  it('leaves out an agent that is missing, signed out or too old', () => {
    expect(isProviderConnected(entry(report({ state: 'missing', installed: null, signedIn: undefined })))).toBe(false);
    expect(isProviderConnected(entry(report({ signedIn: false })))).toBe(false);
    expect(isProviderConnected(entry(report({ state: 'update-required', installed: '0.150.0' })))).toBe(false);
  });
});

describe('a provider still being asked whether it is signed in', () => {
  it('is an agent that has said nothing yet, neither about its sign-in nor about its CLI', () => {
    expect(isProviderChecking(entry(undefined, { ready: false }))).toBe(true);
  });

  it('is no longer asked once it answered: signed in, signed out or missing', () => {
    expect(isProviderChecking(entry())).toBe(false);
    expect(isProviderChecking(entry(report({ signedIn: false }), { ready: false }))).toBe(false);
    expect(isProviderChecking(entry(report({ state: 'missing', installed: null }), { ready: false }))).toBe(false);
  });

  it('is never one turned off, nor one that only needs a key, which is read at once', () => {
    expect(isProviderChecking(entry(undefined, { ready: false, enabled: false }))).toBe(false);
    expect(isProviderChecking({ ...entry(undefined, { ready: false }), name: 'openai', agentName: undefined })).toBe(false);
  });
});
