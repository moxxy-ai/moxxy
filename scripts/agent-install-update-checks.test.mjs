import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  expectedOrigin,
  installUpdateEnv,
  isVendorOutage,
  judgeAfter,
  judgeAppBundle,
  judgeDetection,
  judgeUpdate,
  parseInstallUpdateArgs,
  pinnedInstall,
  previousVersion,
  firstOnPath,
  installFailureTail,
  windowsSystemFirst,
  withoutAgentDirs,
} from './agent-install-update-checks.mjs';

const byNumber = (a, b) => {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
};

const CLAUDE = {
  name: 'Claude Code',
  install: {
    posix: "script=$(curl -fsSL 'https://claude.ai/install.sh') && printf '%s\\n' \"$script\" | bash",
    windows: 'irm https://claude.ai/install.ps1 | iex',
  },
};
const CODEX = {
  name: 'Codex',
  install: {
    posix: "script=$(curl -fsSL 'https://chatgpt.com/codex/install.sh') && printf '%s\\n' \"$script\" | sh",
    windows: 'irm https://chatgpt.com/codex/install.ps1 | iex',
  },
  installEnv: { CODEX_NON_INTERACTIVE: '1' },
};
const OPENCODE = {
  name: 'OpenCode',
  npmPackage: '@opencode/cli',
  install: {
    posix: "script=$(curl -fsSL 'https://opencode.ai/v2/install') && printf '%s\\n' \"$script\" | bash",
    windows: 'npm install -g @opencode/cli',
  },
};

test('reads the agents and the version to start from', () => {
  const known = ['claude', 'codex', 'opencode', 'agy'];
  assert.deepEqual(parseInstallUpdateArgs([], known), { agents: known, from: 'previous' });
  assert.deepEqual(parseInstallUpdateArgs(['--agent', 'codex', '--from=minimum'], known), { agents: ['codex'], from: 'minimum' });
  assert.throws(() => parseInstallUpdateArgs(['--from', 'oldest'], known), /--from must be one of previous, minimum/);
  assert.throws(() => parseInstallUpdateArgs(['--agent', 'gemini'], known), /unknown agent "gemini"/);
});

test('the previous version is the newest stable release below the one offered', () => {
  const versions = ['2.1.346', '2.1.347', '2.1.348', '2.1.349-beta.1', '2.1.350'];
  assert.equal(previousVersion(versions, '2.1.348', byNumber), '2.1.347');
  assert.equal(previousVersion(versions, '2.1.350', byNumber), '2.1.348');
  assert.equal(previousVersion(['2.1.348'], '2.1.348', byNumber), null);
});

test("pins the version through each vendor's own installer line", () => {
  const claude = pinnedInstall('claude', CLAUDE, '2.1.347', 'darwin');
  assert.equal(claude.line, `${CLAUDE.install.posix} -s -- 2.1.347`);
  assert.deepEqual(pinnedInstall('claude', CLAUDE, '2.1.347', 'win32'), {
    line: '& ([scriptblock]::Create((irm https://claude.ai/install.ps1))) 2.1.347',
    env: {},
  });

  // Codex reads the release from CODEX_RELEASE on both systems, so its line stays Moxxy's own.
  assert.deepEqual(pinnedInstall('codex', CODEX, '0.177.0', 'linux'), {
    line: CODEX.install.posix,
    env: { CODEX_NON_INTERACTIVE: '1', CODEX_RELEASE: '0.177.0' },
  });
  assert.equal(pinnedInstall('codex', CODEX, '0.177.0', 'win32').env.CODEX_RELEASE, '0.177.0');

  assert.equal(pinnedInstall('opencode', OPENCODE, '2.5.0', 'linux').line, `${OPENCODE.install.posix} -s -- --version 2.5.0`);
  assert.equal(
    pinnedInstall('opencode', OPENCODE, '2.5.0', 'win32', { npmPrefix: 'C:\\t\\npm' }).line,
    "npm install -g --prefix 'C:\\t\\npm' --no-fund --no-audit @opencode/cli@2.5.0",
  );
  // Google's installer takes no version: its pinned release is downloaded instead.
  assert.equal(pinnedInstall('agy', { name: 'Google Antigravity' }, '1.5.29', 'linux'), null);
});

test('never puts anything but a plain version into an installer line', () => {
  assert.throws(() => pinnedInstall('claude', CLAUDE, '2.1.347; rm -rf ~', 'linux'), /not a plain version/);
  assert.throws(() => pinnedInstall('opencode', OPENCODE, '2.5.0', 'win32', { npmPrefix: "C:\\it's" }), /quote/);
});

test('each install is expected to come from the vendor installer, OpenCode on Windows from npm', () => {
  assert.equal(expectedOrigin('claude', 'darwin'), 'installer');
  assert.equal(expectedOrigin('agy', 'win32'), 'installer');
  assert.equal(expectedOrigin('opencode', 'linux'), 'installer');
  assert.equal(expectedOrigin('opencode', 'win32'), 'npm');
});

test('a home of its own, as each system lays it out, with no credential or agent override', () => {
  const base = {
    PATH: '/usr/bin',
    HOME: '/Users/dev',
    ANTHROPIC_API_KEY: 'k',
    CODEX_HOME: '/Users/dev/.codex',
    CLAUDE_CONFIG_DIR: '/Users/dev/.claude',
    CLAUDE_CODE_EXECUTABLE: '/x/claude',
    MOXXY_HOME: '/Users/dev/.moxxy',
  };
  const posix = installUpdateEnv(base, '/tmp/h', 'darwin');
  assert.equal(posix.HOME, '/tmp/h');
  assert.equal(posix.XDG_CONFIG_HOME, '/tmp/h/.config');
  assert.equal(posix.TMPDIR, '/tmp/h/tmp');
  assert.equal(posix.PATH, '/usr/bin');
  for (const name of ['ANTHROPIC_API_KEY', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_EXECUTABLE', 'MOXXY_HOME']) {
    assert.equal(name in posix, false, name);
  }

  const windows = installUpdateEnv({ Path: 'C:\\Windows' }, 'C:\\t\\h', 'win32');
  assert.equal(windows.USERPROFILE, 'C:\\t\\h');
  assert.equal(windows.LOCALAPPDATA, 'C:\\t\\h\\AppData\\Local');
  assert.equal(windows.APPDATA, 'C:\\t\\h\\AppData\\Roaming');
  assert.equal(windows.Path, 'C:\\Windows');
});

test("drops the PATH folders holding a developer's own agent copies", () => {
  const has = (dir) => dir === '/Users/dev/.local/bin';
  assert.equal(withoutAgentDirs('/usr/bin:/Users/dev/.local/bin:/bin', 'darwin', has), '/usr/bin:/bin');
  assert.equal(withoutAgentDirs('C:\\Windows;;C:\\x', 'win32', () => false), 'C:\\Windows;C:\\x');
});

test('tells a vendor outage from a failure Moxxy has to fix', () => {
  assert.equal(isVendorOutage('curl: (6) Could not resolve host: claude.ai'), true);
  assert.equal(isVendorOutage('Failed to get latest version: 503 Service Unavailable'), true);
  assert.equal(isVendorOutage('npm error code ETIMEDOUT'), true);
  assert.equal(isVendorOutage('Version 2.5.0 is not available for linux-x64'), false);
});

const report = (fields) => ({ command: 'claude', minimum: '2.1.296', checkedAt: 0, ...fields });

test('an old install is detected where its installer put it, with an update Moxxy runs itself', () => {
  const ok = judgeDetection(
    report({ state: 'update-available', installed: '2.1.347', latest: '2.1.348', origin: 'installer', path: '/h/.local/bin/claude' }),
    { installed: '2.1.347', origin: 'installer', name: 'Claude Code' },
  );
  assert.equal(ok.canUpdate, true);
  assert.deepEqual(ok.results.map((r) => [r.check, r.status]), [['install origin', 'pass'], ['update offered', 'pass']]);
});

test('an install taken for part of an app fails, with what Moxxy would tell the person', () => {
  const judged = judgeDetection(
    report({ state: 'update-available', installed: '2.1.347', latest: '2.1.348', origin: 'app', manualUpdate: 'it is part of claude.app, which updates it' }),
    { installed: '2.1.347', origin: 'installer', name: 'Claude Code' },
  );
  assert.equal(judged.canUpdate, false);
  assert.equal(judged.results[0].status, 'fail');
  assert.match(judged.results[0].detail, /app, expected installer.*part of claude\.app/);
});

test('a missing, misread or not-offered install is a failure, a held-back newest is not supported', () => {
  const want = { installed: '2.1.347', origin: 'installer', name: 'Claude Code' };
  assert.equal(judgeDetection(report({ state: 'missing', installed: null }), want).results[0].status, 'fail');
  const misread = judgeDetection(report({ state: 'update-available', installed: '2.1.340', latest: '2.1.348', origin: 'installer' }), want);
  assert.equal(misread.results.at(-1).status, 'fail');
  const notOffered = judgeDetection(report({ state: 'current', installed: '2.1.347', latest: '2.1.347', origin: 'installer' }), want);
  assert.equal(notOffered.results.at(-1).status, 'skip');
  const held = judgeDetection(
    report({ state: 'current', installed: '2.1.347', latest: '2.1.347', origin: 'installer', knownIssue: { version: '2.1.348', reason: 'breaks' } }),
    want,
  );
  assert.equal(held.results.at(-1).status, 'na');
  assert.equal(held.canUpdate, false);
});

test('only an update that left the new version passes', () => {
  assert.equal(judgeUpdate({ ok: true, outcome: 'updated', message: 'Updated to 2.1.348' }).status, 'pass');
  assert.equal(judgeUpdate({ ok: true, outcome: 'unchanged', message: 'still 2.1.347' }).status, 'fail');
  assert.equal(judgeUpdate({ ok: false, message: 'It ended with exit code 1.' }).status, 'fail');
});

test('after the update the copy is current at the version Moxxy offered, or newer, and still updated by Moxxy', () => {
  const want = { origin: 'installer' };
  const current = (fields) => report({ state: 'current', origin: 'installer', ...fields });
  assert.equal(judgeAfter(current({ installed: '2.1.348', latest: '2.1.348' }), '2.1.348', byNumber, want).status, 'pass');
  assert.equal(judgeAfter(current({ installed: '2.1.349', latest: '2.1.349' }), '2.1.348', byNumber, want).status, 'pass');
  const stale = judgeAfter(report({ state: 'update-available', installed: '2.1.347', latest: '2.1.348', origin: 'installer' }), '2.1.348', byNumber, want);
  assert.equal(stale.status, 'fail');
  assert.match(stale.detail, /2\.1\.347/);
  // The copy the update left is taken for part of an app: the next update would be refused.
  const app = judgeAfter(current({ installed: '2.1.348', origin: 'app', manualUpdate: 'it is part of claude.app, which updates it' }), '2.1.348', byNumber, want);
  assert.equal(app.status, 'fail');
  assert.match(app.detail, /app, expected installer.*part of claude\.app/);
});

test("Claude's macOS app bundle is judged only after an install and update that went well", () => {
  const bundle = '/h/.local/share/claude/versions/bundles/2.1.351@f4f43b9b4fde.4afe72cb/claude.app/Contents/MacOS/claude';
  assert.equal(judgeAppBundle(bundle, { updated: true }).status, 'pass');
  // Claude installed and updated, yet left no claude.app: this check no longer covers that layout, so red.
  const plain = judgeAppBundle('/h/.local/share/claude/versions/2.1.351', { updated: true });
  assert.equal(plain.status, 'fail');
  assert.match(plain.detail, /no longer covers that layout/);
  // An install or update that did not get through (a vendor outage among them) says nothing of the layout.
  assert.equal(judgeAppBundle(undefined, { updated: false }), null);
});

test('a vendor outage while installing Claude is not checked, never red', () => {
  assert.equal(isVendorOutage('Failed to get latest version: 503 Service Unavailable'), true);
  assert.equal(isVendorOutage('curl: (28) Operation timed out after 30000 milliseconds'), true);
});

test("on Windows the system's own programs come first on PATH, as on a person's computer", () => {
  // Git for Windows puts its own tar first in CI; Codex's installer needs the system's.
  assert.equal(
    windowsSystemFirst('C:\\Program Files\\Git\\usr\\bin;C:\\Windows\\system32;C:\\x', 'C:\\Windows'),
    'C:\\Windows\\System32;C:\\Program Files\\Git\\usr\\bin;C:\\x',
  );
  assert.equal(windowsSystemFirst('C:\\x', 'C:\\Windows'), 'C:\\Windows\\System32;C:\\x');
});

test('a failed install is reported by the lines of its error, not its progress', () => {
  const ran = { code: 1, stdout: '==> Resolved version: 0.177.4\n==> Downloading Codex CLI\n', stderr: 'install failed: could not unpack the archive\nAt line 1103\n' };
  assert.equal(installFailureTail(ran), 'install failed: could not unpack the archive · At line 1103');
  assert.equal(installFailureTail({ code: 1, stdout: 'a\nb\nc\nd\n', stderr: '' }), 'b · c · d');
});

test('names the program a command runs first on PATH, to show which tar an installer gets', () => {
  const files = new Set(['C:\\Program Files\\Git\\usr\\bin\\tar.exe', 'C:\\Windows\\System32\\tar.exe']);
  const exists = (file) => files.has(file);
  const pathValue = 'C:\\x;C:\\Program Files\\Git\\usr\\bin;C:\\Windows\\System32';
  assert.equal(firstOnPath('tar', pathValue, 'win32', exists), 'C:\\Program Files\\Git\\usr\\bin\\tar.exe');
  assert.equal(firstOnPath('tar', 'C:\\Windows\\System32;C:\\Program Files\\Git\\usr\\bin', 'win32', exists), 'C:\\Windows\\System32\\tar.exe');
  assert.equal(firstOnPath('tar', 'C:\\x', 'win32', exists), null);
  assert.equal(firstOnPath('tar', '/usr/bin:/bin', 'linux', (file) => file === '/bin/tar'), '/bin/tar');
});

test("on a throwaway CI machine the system's own home is kept, credentials and overrides still dropped", () => {
  const base = { Path: 'C:\\Windows', USERPROFILE: 'C:\\Users\\runneradmin', LOCALAPPDATA: 'C:\\Users\\runneradmin\\AppData\\Local', TEMP: 'C:\\T', CODEX_HOME: 'C:\\x', OPENAI_API_KEY: 'k', MOXXY_HOME: 'C:\\m' };
  const env = installUpdateEnv(base, 'C:\\Users\\runneradmin', 'win32', { ownHome: true });
  assert.equal(env.USERPROFILE, 'C:\\Users\\runneradmin');
  assert.equal(env.LOCALAPPDATA, 'C:\\Users\\runneradmin\\AppData\\Local');
  assert.equal(env.TEMP, 'C:\\T');
  for (const name of ['CODEX_HOME', 'OPENAI_API_KEY', 'MOXXY_HOME']) assert.equal(name in env, false, name);
});
