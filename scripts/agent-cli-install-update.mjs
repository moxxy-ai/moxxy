#!/usr/bin/env node
/**
 * Does Moxxy still find, judge and update Claude Code, Codex, OpenCode and
 * Antigravity the way their vendors install them today? For each agent, in a
 * throwaway home laid out as a real one:
 *
 *   1. the vendor's own installer puts the release before the newest (or
 *      Moxxy's minimum) where it puts it for a person;
 *   2. Moxxy's check must find it there, as an install it updates itself, at
 *      that version, with the newest offered;
 *   3. Moxxy's update (the one behind the Update button and
 *      `moxxy agents update`) must leave the newest;
 *   4. Moxxy's check afterwards must call it current and offer nothing more.
 *
 * No account, key or model: nothing is signed in. The developer's own agent
 * copies are taken off PATH, so they are never found or updated.
 *
 *   pnpm build
 *   node scripts/agent-cli-install-update.mjs                 # every agent, from the previous release
 *   node scripts/agent-cli-install-update.mjs --agent claude --from minimum
 *
 * Exit 0: every check passed. 1: one failed, which Moxxy has to fix. 2: a check
 * could not run (a vendor download failed, nothing newer to update to).
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { renderReport, summarize } from './agent-checks.mjs';
import {
  expectedOrigin,
  installUpdateEnv,
  firstOnPath,
  installFailureTail,
  isVendorOutage,
  judgeAfter,
  judgeAppBundle,
  judgeDetection,
  judgeUpdate,
  parseInstallUpdateArgs,
  pinnedInstall,
  previousVersion,
  windowsSystemFirst,
  withoutAgentDirs,
} from './agent-install-update-checks.mjs';
import { collect, gitState, removeWorkDir } from './agent-cli-env.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const kit = await import(pathToFileURL(path.join(repoRoot, 'packages', 'agent-connection-kit', 'dist', 'index.js')).href);
const { ANTIGRAVITY_CLI, CLAUDE_CLI, CODEX_CLI, OPENCODE_CLI, agentVersionSource, checkAgentCli, compareVersions, installInvocation, runAgentCliAction } = kit;

const platform = process.platform;
/**
 * `claude-app` is Claude Code CLI on macOS with its update laying it out inside
 * an app bundle (`versions/bundles/<version>@<build>/claude.app`, as seen with
 * Claude 2.1.351), which CLAUDE_CODE_NATIVE_APP_BUNDLE=1 asks for. It is the
 * CLI, not the Claude desktop app, and Moxxy must keep updating it.
 */
const AGENTS = {
  claude: CLAUDE_CLI,
  ...(platform === 'darwin' ? { 'claude-app': CLAUDE_CLI } : {}),
  codex: CODEX_CLI,
  opencode: OPENCODE_CLI,
  agy: ANTIGRAVITY_CLI,
};
/** The vendor each run installs from: `claude-app` is Claude. */
const vendorOf = (agent) => (agent === 'claude-app' ? 'claude' : agent);
const INSTALL_TIMEOUT_MS = 10 * 60_000;
/** Google's release Moxxy's minimum is, with its checksums, from the ACP registry pinned in agent-cli-compat.mjs. */
const AGY_PINNED_REGISTRY = 'https://raw.githubusercontent.com/agentclientprotocol/registry/3947e4d039bd5bcd1f250516161bdf7d98dff1a2/antigravity-acp/agent.json';

const developerEnv = { ...process.env };
const pathKey = Object.keys(developerEnv).find((name) => (platform === 'win32' ? name.toUpperCase() === 'PATH' : name === 'PATH')) ?? 'PATH';
const root = mkdtempSync(path.join(tmpdir(), 'moxxy-agent-install-update-'));
const results = [];
const versions = {};
const record = (agent, check, status, detail) => {
  results.push({ agent, check, status, ...(detail ? { detail } : {}) });
  console.log(`[${status.toUpperCase()}] ${agent} · ${check}${detail ? ` — ${detail}` : ''}`);
};
const message = (error) => (error instanceof Error ? error.message : String(error));

/** Whether `dir` holds any agent's CLI. */
function holdsAgent(dir) {
  const names = Object.values(AGENTS).map((desc) => desc.command);
  const files = platform === 'win32' ? names.flatMap((name) => [`${name}.exe`, `${name}.cmd`, `${name}.ps1`]) : names;
  return files.some((file) => existsSync(path.join(dir, file)));
}

/** The developer's PATH with their own agent copies left out, read once before any home is swapped in. */
const withoutCopies = withoutAgentDirs(developerEnv[pathKey] ?? '', platform, holdsAgent);
const cleanPath = platform === 'win32' ? windowsSystemFirst(withoutCopies, developerEnv.SystemRoot ?? 'C:\\Windows') : withoutCopies;

/**
 * On a Windows CI machine, which is thrown away after the job, the agents go
 * into the machine's own home: Codex and Claude ask Windows for the home and
 * would miss a throwaway one given through variables. Everywhere else, and on
 * a developer's computer always, each agent gets a throwaway home.
 */
const ownHome = platform === 'win32' && developerEnv.GITHUB_ACTIONS === 'true';
const systemHome = homedir();

/** Points this process, and so every installer, updater and CLI it starts, at `home`. */
function enterHome(home) {
  const env = installUpdateEnv({ ...developerEnv, [pathKey]: cleanPath }, home, platform, { ownHome });
  for (const name of Object.keys(process.env)) if (!(name in env)) delete process.env[name];
  Object.assign(process.env, env);
  if (ownHome) return;
  for (const dir of Object.values(env).filter((value) => typeof value === 'string' && value.startsWith(home))) mkdirSync(dir, { recursive: true });
}

async function fetchJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}

/** The version to start from and, for Google, the download that is its installer's result. */
async function startingPoint(agent, desc, from, offered) {
  if (agent === 'agy') {
    const registry = await fetchJson(AGY_PINNED_REGISTRY);
    if (registry.version !== desc.minimumVersion) throw new Error(`the pinned Antigravity release is ${registry.version}, Moxxy's minimum ${desc.minimumVersion}: update AGY_PINNED_REGISTRY`);
    const system = platform === 'win32' ? 'windows' : platform;
    const file = registry.distribution.binary[`${system}-${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}`];
    if (!file) throw new Error(`no pinned Antigravity build for ${system} ${process.arch}`);
    return { version: registry.version, download: { url: file.archive, sha256: file.sha256 } };
  }
  if (from === 'minimum') return { version: desc.minimumVersion };
  const listed = await fetchJson(`https://registry.npmjs.org/${desc.npmPackage}`);
  const version = previousVersion(Object.keys(listed.versions ?? {}), offered, compareVersions);
  if (!version) throw new Error(`npm lists no ${desc.npmPackage} release below ${offered}`);
  return { version };
}

/** Runs an installer line the way Moxxy's Install does: a POSIX shell, or Windows PowerShell by its full path. */
async function runInstallLine(line, env, logFile) {
  const { command, args } = installInvocation({ install: { posix: line, windows: line } }, platform);
  const child = spawn(command, [...args], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const timer = setTimeout(() => child.kill(), INSTALL_TIMEOUT_MS);
  const ran = await collect(child);
  clearTimeout(timer);
  writeFileSync(logFile, `${line}\n\n${ran.stdout}\n${ran.stderr}`);
  return ran;
}

/** Puts Google's pinned release where its installer puts the CLI, checked against the registry's digest. */
async function placeGoogleRelease(download, home) {
  if (!download.url.startsWith('https://storage.googleapis.com/antigravity-public/antigravity-cli/')) throw new Error('unexpected Antigravity download URL');
  const response = await fetch(download.url, { signal: AbortSignal.timeout(120_000), redirect: 'error' });
  if (!response.ok) throw new Error(`Antigravity download answered ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== download.sha256) throw new Error('Antigravity checksum mismatch');
  if (platform === 'win32') {
    const dir = path.join(home, 'AppData', 'Local', 'agy', 'bin');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'agy.exe'), bytes);
    return;
  }
  const staging = path.join(root, 'agy-staging');
  mkdirSync(staging, { recursive: true });
  writeFileSync(path.join(staging, 'cli.tar.gz'), bytes);
  const unpacked = await collect(spawn('tar', ['-xzf', path.join(staging, 'cli.tar.gz'), '-C', staging, 'antigravity'], { stdio: ['ignore', 'pipe', 'pipe'] }));
  if (unpacked.code !== 0) throw new Error(`could not unpack Antigravity: ${unpacked.stderr.trim()}`);
  const dir = path.join(home, '.local', 'bin');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'agy'), readFileSync(path.join(staging, 'antigravity')), { mode: 0o755 });
}

/** Installs the old version; false (with the reason recorded) when the vendor's side could not. */
async function installOld(agent, desc, start, home, search) {
  if (start.download) {
    try {
      await placeGoogleRelease(start.download, home);
      return true;
    } catch (error) {
      record(agent, 'old version installed', isVendorOutage(message(error)) ? 'skip' : 'fail', message(error));
      return false;
    }
  }
  const pinned = pinnedInstall(vendorOf(agent), desc, start.version, platform, { npmPrefix: search.npmPrefix });
  let last;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    last = await runInstallLine(pinned.line, pinned.env, path.join(root, `${agent}-install-${attempt}.log`));
    if (last.code === 0) return true;
  }
  const printed = `${last.stderr}\n${last.stdout}`.trim();
  record(agent, 'old version installed', isVendorOutage(printed) ? 'skip' : 'fail', `${desc.name} ${start.version}: exit ${last.code} — ${installFailureTail(last)}`);
  console.log(`--- ${desc.name} installer output ---\n${printed}\n---`);
  return false;
}

async function checkAgent(agent, from) {
  const desc = AGENTS[agent];
  const home = ownHome ? systemHome : path.join(root, `${agent}-home`);
  mkdirSync(home, { recursive: true });
  enterHome(home);
  if (agent === 'claude-app') process.env.CLAUDE_CODE_NATIVE_APP_BUNDLE = '1';
  const npmPrefix = agent === 'opencode' && platform === 'win32' ? path.join(root, `${agent}-npm`) : undefined;
  const search = {
    home,
    platform,
    pathEnv: npmPrefix ? `${npmPrefix};${cleanPath}` : cleanPath,
    fallbackPathEnv: '',
    cacheFile: path.join(root, `${agent}-moxxy-cache`, 'agent-cli-latest.json'),
    ...(npmPrefix ? { npmPrefix } : {}),
  };
  const origin = expectedOrigin(vendorOf(agent), platform);

  // The newest version, read where Moxxy reads it for an install of this origin.
  const offered = await agentVersionSource(desc, { origin }, { home }).fetch();
  if (!offered) {
    record(agent, 'old version installed', 'skip', `could not read the newest ${desc.name} the vendor offers`);
    return;
  }
  let start;
  try {
    start = await startingPoint(vendorOf(agent), desc, from, offered);
  } catch (error) {
    record(agent, 'old version installed', isVendorOutage(message(error)) ? 'skip' : 'fail', message(error));
    return;
  }
  if (!(await installOld(agent, desc, start, home, search))) return;
  record(agent, 'old version installed', 'pass', `${start.version} via ${start.download ? 'the pinned release, where its installer puts it' : "the vendor's installer"}`);

  const before = await checkAgentCli(desc, { ...search, refresh: true });
  const detection = judgeDetection(before, { installed: start.version, origin, name: desc.name });
  for (const result of detection.results) record(agent, result.check, result.status, result.detail);
  if (!detection.canUpdate) return;

  const logFile = path.join(root, `${agent}-update.log`);
  const updated = await runAgentCliAction(desc, 'update', { ...search, logFile, silenceLimitMs: 5 * 60_000 });
  const update = judgeUpdate(updated);
  record(agent, update.check, update.status, update.detail);
  if (update.status !== 'pass') {
    console.log(readFileSyncSafe(logFile));
    return;
  }
  const after = await checkAgentCli(desc, search);
  versions[agent] = `${start.version} → ${after.installed ?? '?'}`;
  const judged = judgeAfter(after, before.latest, compareVersions, { origin });
  record(agent, judged.check, judged.status, judged.detail);
  if (agent === 'claude-app') {
    const bundle = judgeAppBundle(after.path ? realpathSync(after.path) : undefined, { updated: true });
    if (bundle) record(agent, bundle.check, bundle.status, bundle.detail);
  }
}

function readFileSyncSafe(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

async function main() {
  const { agents, from } = parseInstallUpdateArgs(process.argv.slice(2), Object.keys(AGENTS));
  const startedAt = new Date().toISOString();
  const system = `${platform} ${process.arch}`;
  console.log(`Agent CLI install & update — ${agents.join(', ')} on ${system}, from the ${from} release`);
  if (platform === 'win32') {
    // Which tar an installer gets: Codex's unpacks with it, and Git's cannot read `C:\` paths.
    const tar = (value) => firstOnPath('tar', value, platform, existsSync) ?? 'none';
    console.log(`tar first on PATH: ${tar(developerEnv[pathKey] ?? '')} as started, ${tar(cleanPath)} for the installers`);
  }
  for (const agent of agents) {
    try {
      await checkAgent(agent, from);
    } catch (error) {
      record(agent, 'check', 'fail', message(error));
    }
  }
  const report = renderReport({ title: `Agent CLI install & update (${system}, from ${from})`, ...(await gitState(repoRoot)), startedAt, versions, results });
  if (developerEnv.GITHUB_STEP_SUMMARY) appendFileSync(developerEnv.GITHUB_STEP_SUMMARY, `${report}\n`);
  console.log(`\n${report}`);
  return summarize(results).exitCode;
}

main()
  .then((code) => { process.exitCode = code; }, (error) => {
    console.error(`[FAIL] ${message(error)}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    const left = await removeWorkDir(root);
    if (left) console.log(left);
  });
