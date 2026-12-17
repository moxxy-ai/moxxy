/**
 * The parts of the agent install & update check that touch no CLI, no network
 * and no disk: which version to start from, the vendor installer line that
 * pins it, the home each run gets, and what Moxxy's check and update results
 * must say. Used by agent-cli-install-update.mjs.
 */
import path from 'node:path';

export const FROM_CHOICES = ['previous', 'minimum'];

/** `--agent <id>` (repeatable, default every known agent) and `--from previous|minimum`. */
export function parseInstallUpdateArgs(argv, known) {
  const agents = [];
  let from = 'previous';
  for (let i = 0; i < argv.length; i += 1) {
    const [flag, inline] = argv[i].split('=', 2);
    const value = () => inline ?? argv[++i];
    if (flag === '--agent') {
      const agent = value();
      if (!known.includes(agent)) throw new Error(`unknown agent "${agent}" (known: ${known.join(', ')})`);
      if (!agents.includes(agent)) agents.push(agent);
    } else if (flag === '--from') {
      from = value();
      if (!FROM_CHOICES.includes(from)) throw new Error(`--from must be one of ${FROM_CHOICES.join(', ')}`);
    } else {
      throw new Error(`unknown option ${argv[i]}`);
    }
  }
  return { agents: agents.length > 0 ? agents : [...known], from };
}

const PLAIN_VERSION = /^\d+\.\d+\.\d+$/;

/** The newest stable release below `latest`, the one an install a day behind would have; null when there is none. */
export function previousVersion(versions, latest, compare) {
  let best = null;
  for (const version of versions) {
    if (!PLAIN_VERSION.test(version) || compare(version, latest) >= 0) continue;
    if (!best || compare(version, best) > 0) best = version;
  }
  return best;
}

function plainVersion(version) {
  if (!PLAIN_VERSION.test(version)) throw new Error(`"${version}" is not a plain version; refusing to put it in an installer line`);
  return version;
}

/**
 * The installer line that installs `version` the way a person installs the
 * agent, built from Moxxy's own install line wherever the vendor takes a
 * version: Claude as an argument, Codex from CODEX_RELEASE, OpenCode as
 * `--version` (on Windows, npm into a prefix of the run's own). Null for
 * Google, whose installer only brings the newest.
 */
export function pinnedInstall(agent, desc, version, platform, opts = {}) {
  const pinned = plainVersion(version);
  const env = { ...desc.installEnv };
  const windows = platform === 'win32';
  switch (agent) {
    case 'claude': {
      if (!windows) return { line: `${desc.install.posix} -s -- ${pinned}`, env };
      const url = /^irm (\S+) \| iex$/.exec(desc.install.windows)?.[1];
      if (!url) throw new Error(`cannot pin a version in "${desc.install.windows}"`);
      return { line: `& ([scriptblock]::Create((irm ${url}))) ${pinned}`, env };
    }
    case 'codex':
      return { line: windows ? desc.install.windows : desc.install.posix, env: { ...env, CODEX_RELEASE: pinned } };
    case 'opencode': {
      if (!windows) return { line: `${desc.install.posix} -s -- --version ${pinned}`, env };
      if (!opts.npmPrefix || opts.npmPrefix.includes("'")) throw new Error(`cannot quote the npm prefix ${opts.npmPrefix}`);
      return { line: `npm install -g --prefix '${opts.npmPrefix}' --no-fund --no-audit ${desc.npmPackage}@${pinned}`, env };
    }
    default:
      return null;
  }
}

/** Where Moxxy must find each install: the vendor's installer, except OpenCode on Windows, which ships through npm. */
export function expectedOrigin(agent, platform) {
  return agent === 'opencode' && platform === 'win32' ? 'npm' : 'installer';
}

/** Variables that point a CLI or Moxxy elsewhere than the run's home, or sign it in. */
const DROPPED_ENV = [
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'OPENAI_API_KEY', 'CODEX_API_KEY', 'OPENCODE_API_KEY',
  'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEX_INSTALL_DIR', 'OPENCODE_INSTALL_DIR',
  'CLAUDE_CODE_EXECUTABLE', 'CODEX_EXECUTABLE', 'OPENCODE_EXECUTABLE', 'AGY_EXECUTABLE',
];

/**
 * `base` with every home-like folder in `home`, laid out as the system lays
 * out a real one, so installers and Moxxy put and look for the CLIs where they
 * would for a person, and nothing of the developer's is read or changed.
 * With `ownHome`, on a throwaway CI machine, the system's own home stays:
 * Windows programs can ask the system for it and ignore the variables.
 */
export function installUpdateEnv(base, home, platform, { ownHome = false } = {}) {
  const env = {};
  for (const [name, value] of Object.entries(base)) {
    if (value === undefined || DROPPED_ENV.includes(name) || name.startsWith('MOXXY_')) continue;
    env[name] = value;
  }
  if (ownHome) return env;
  if (platform === 'win32') {
    const at = (...parts) => path.win32.join(home, ...parts);
    return { ...env, HOME: home, USERPROFILE: home, LOCALAPPDATA: at('AppData', 'Local'), APPDATA: at('AppData', 'Roaming'), TEMP: at('tmp'), TMP: at('tmp') };
  }
  const at = (...parts) => path.posix.join(home, ...parts);
  return {
    ...env,
    HOME: home,
    XDG_CONFIG_HOME: at('.config'),
    XDG_DATA_HOME: at('.local', 'share'),
    XDG_STATE_HOME: at('.local', 'state'),
    XDG_CACHE_HOME: at('.cache'),
    TMPDIR: at('tmp'),
  };
}

/** `pathValue` without the folders `hasAgent` finds an agent CLI in, so a developer's own copies are never found or updated. */
export function withoutAgentDirs(pathValue, platform, hasAgent) {
  const delimiter = platform === 'win32' ? ';' : ':';
  return pathValue.split(delimiter).filter((dir) => dir && !hasAgent(dir)).join(delimiter);
}

/**
 * `pathValue` with Windows' own System32 first, as on a person's computer. CI
 * shells put Git's Unix tools first, whose tar cannot read the `C:\\` paths
 * Codex's installer hands it.
 */
export function windowsSystemFirst(pathValue, systemRoot) {
  const system = path.win32.join(systemRoot, 'System32');
  const rest = pathValue.split(';').filter((dir) => dir && dir.toLowerCase() !== system.toLowerCase());
  return [system, ...rest].join(';');
}

/** The file `name` runs as, first on `pathValue` (`name.exe` on Windows); null when none is there. */
export function firstOnPath(name, pathValue, platform, exists) {
  const windows = platform === 'win32';
  const paths = windows ? path.win32 : path.posix;
  for (const dir of pathValue.split(windows ? ';' : ':').filter(Boolean)) {
    const file = paths.join(dir, windows ? `${name}.exe` : name);
    if (exists(file)) return file;
  }
  return null;
}

/** The last lines a failed install printed on stderr, else on stdout: where its error is, not its progress. */
export function installFailureTail(ran) {
  const lines = (text) => text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const errors = lines(ran.stderr);
  return (errors.length > 0 ? errors : lines(ran.stdout)).slice(-3).join(' · ');
}

const OUTAGE = /curl: \((?:5|6|7|28|35|52|56)\)|\b(?:500|502|503|504)\b|service unavailable|bad gateway|gateway time-?out|\bENOTFOUND\b|\bEAI_AGAIN\b|\bETIMEDOUT\b|\bECONNRESET\b|\bECONNREFUSED\b|could not resolve host|unable to connect to the remote server|the operation has timed out|socket hang up|rate limit/i;

/** Whether an install failed on the vendor's servers or the network rather than on anything Moxxy decides. */
export function isVendorOutage(text) {
  return OUTAGE.test(text);
}

/**
 * What Moxxy's check said of the old install: found where its installer put it,
 * as an install Moxxy updates itself, at the old version, with the newest one
 * offered. `canUpdate` is false when there is nothing (or nothing allowed) to update to.
 */
export function judgeDetection(report, want) {
  if (report.state === 'missing') {
    return { canUpdate: false, results: [{ check: 'install origin', status: 'fail', detail: `Moxxy does not find ${want.name} where its installer put it` }] };
  }
  const results = [];
  const manual = report.manualUpdate ? ` — Moxxy would tell the person: ${report.manualUpdate}` : '';
  const originOk = report.origin === want.origin && !report.manualUpdate;
  results.push(
    originOk
      ? { check: 'install origin', status: 'pass', detail: `${report.origin} at ${report.path ?? '?'}` }
      : { check: 'install origin', status: 'fail', detail: `${report.origin ?? 'unknown'}, expected ${want.origin}${manual}` },
  );
  const offered = report.state === 'update-available' || report.state === 'update-required';
  let update;
  if (report.installed !== want.installed) {
    update = { check: 'update offered', status: 'fail', detail: `Moxxy read ${report.installed ?? 'no version'}, the installer put ${want.installed}` };
  } else if (offered) {
    update = { check: 'update offered', status: 'pass', detail: `${report.installed} → ${report.latest}` };
  } else if (report.knownIssue) {
    update = { check: 'update offered', status: 'na', detail: `the newest, ${report.knownIssue.version}, is held back: ${report.knownIssue.reason}` };
  } else {
    update = { check: 'update offered', status: 'skip', detail: `the vendor offers nothing newer than ${report.installed}` };
  }
  results.push(update);
  return { canUpdate: originOk && update.status === 'pass', results };
}

/** Moxxy's update, judged by what it left: only a new version passes. */
export function judgeUpdate(result) {
  if (result.ok && result.outcome === 'updated') return { check: 'update', status: 'pass', detail: result.message };
  const how = result.ok ? `ended as ${result.outcome ?? 'unknown'}` : 'failed';
  return { check: 'update', status: 'fail', detail: `${how}: ${result.message}` };
}

/**
 * Moxxy's check after the update: current, at the version it offered or a
 * newer one published meanwhile, and still an install Moxxy updates itself,
 * so the next update is offered and runs too.
 */
export function judgeAfter(report, offered, compare, want) {
  const reached = report.installed && compare(report.installed, offered) >= 0;
  if (report.state !== 'current' || !reached) {
    return { check: 'after update', status: 'fail', detail: `${report.state} at ${report.installed ?? 'no version'}, expected ${offered} and no further update` };
  }
  if (report.origin !== want.origin || report.manualUpdate) {
    const manual = report.manualUpdate ? ` — Moxxy would tell the person: ${report.manualUpdate}` : '';
    return { check: 'after update', status: 'fail', detail: `${report.installed}, but ${report.origin ?? 'unknown'}, expected ${want.origin}${manual}` };
  }
  return { check: 'after update', status: 'pass', detail: `${report.installed}, ${report.origin}, nothing more offered` };
}

const CLAUDE_APP_BUNDLE = /\/versions\/bundles\/[^/]+\/claude\.app\/Contents\/MacOS\/claude$/;

/**
 * Whether Claude's update left the macOS app bundle the run asked for
 * (`versions/bundles/<version>@<build>/claude.app/Contents/MacOS/claude`, the
 * layout seen with Claude 2.1.351). Judged only after an install and update
 * that went well: an outage on the vendor's side is not checked, never red.
 * Red when they went well and no bundle came: the check no longer covers that
 * layout, and someone has to change it.
 */
export function judgeAppBundle(realPath, { updated }) {
  if (!updated) return null;
  if (realPath && CLAUDE_APP_BUNDLE.test(realPath)) return { check: 'app bundle', status: 'pass', detail: realPath };
  return {
    check: 'app bundle',
    status: 'fail',
    detail: `Claude installed and updated, but left ${realPath ?? 'no copy'}, no claude.app: this check no longer covers that layout and needs updating`,
  };
}
