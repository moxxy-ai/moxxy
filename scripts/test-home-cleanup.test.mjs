import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const preset = resolve(import.meta.dirname, '../tooling/vitest-preset');

/** One home per test file, on every run: left behind, they pile up by the thousand. */
test('a test run removes the homes it made for its test files', () => {
  // Its long name: Windows may give the short one ("RUNNER~1"), and vitest looks its files up by the long.
  const project = mkdtempSync(join(realpathSync.native(tmpdir()), 'moxxy-test-cleanup-'));
  try {
    writeFileSync(
      join(project, 'vitest.config.mjs'),
      `import preset from ${JSON.stringify(pathToFileURL(join(preset, 'index.js')).href)};
       export default { ...preset, test: { ...preset.test, globals: true, include: ['*.test.mjs'] } };`,
    );
    for (const name of ['a', 'b']) {
      writeFileSync(
        join(project, `${name}.test.mjs`),
        `import { writeFileSync } from 'node:fs';
         it('works in its own home', () => writeFileSync(process.env.HOME + '/file', 'x'));`,
      );
    }
    const run = spawnSync(process.execPath, [join(preset, 'node_modules/vitest/vitest.mjs'), 'run'], {
      cwd: project,
      env: { ...process.env, TMPDIR: project, TEMP: project, TMP: project },
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
    assert.match(run.stdout, /2 passed/);
    assert.deepEqual(readdirSync(project).filter((name) => name.startsWith('moxxy-test-home-')), []);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});
