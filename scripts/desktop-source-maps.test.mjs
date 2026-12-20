import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { SourceMap } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { collectAppBundleFiles } from './app-bundle-files.mjs';

const root = fileURLToPath(new URL('../apps/desktop/', import.meta.url));

test('installers and hot updates exclude source maps', () => {
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('!dist/**/*.map'));
  assert.ok(pkg.build.files.includes('!dist-electron/**/*.map'));
  assert.ok(!Object.keys(collectAppBundleFiles(root)).some((file) => file.endsWith('.map')));
});

// Release builds run this against the exact installer inputs before signing.
if (process.env.MOXXY_SOURCE_MAPS === '1') {
  test('the generated main frame resolves to its TypeScript line and the active bundle carries its ID', () => {
    const files = collectAppBundleFiles(root);
    const ids = JSON.parse(files['dist-electron/main/debug-ids.json'].toString());
    const main = 'dist-electron/main/index.js';
    const map = JSON.parse(readFileSync(path.join(root, main + '.map'), 'utf8'));
    assert.equal(ids['app:///' + main], map.debugId);
    assert.ok(ids.buildId);
    const line = files[main].toString().split('\n').findIndex((s) => s.includes('uncaughtExceptionMonitor'));
    const entry = new SourceMap(map).findEntry(line, 4);
    assert.match(entry.originalSource, /electron\/main\/index\.ts$/);
    const source = readFileSync(path.join(root, 'electron/main/index.ts'), 'utf8');
    assert.match(source.split('\n')[entry.originalLine], /uncaughtExceptionMonitor/);
    const renderer = readdirSync(path.join(root, 'dist/assets')).find((file) => /^index-.*\.js$/.test(file));
    for (const rel of [main, 'dist-electron/preload/index.cjs', 'dist/assets/' + renderer]) {
      const id = ids['app:///' + rel];
      assert.ok(id, rel);
      assert.ok(files[rel].includes('//# debugId=' + id), rel);
      assert.ok(!files[rel].includes('//# sourceMappingURL=' + path.basename(rel) + '.map'));
    }
  });
}

test('release uploads checked maps before signing either artifact, with the token scoped to upload', () => {
  const workflow = readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8');
  const matrix = workflow.slice(workflow.indexOf('\n  desktop-build:'), workflow.indexOf('\n  desktop-release:'));
  const steps = [
    'run: pnpm build',
    'node scripts/desktop-source-maps.mjs',
    'node --test scripts/desktop-source-maps.test.mjs',
    'sentry-cli sourcemaps upload',
    'node scripts/build-app-bundle.mjs',
    'exec electron-builder',
  ];
  let last = -1;
  for (const step of steps) {
    const next = matrix.indexOf(step);
    assert.ok(next > last, step);
    last = next;
  }
  const usesToken = matrix.split('\n      - ').filter((step) => step.includes('secrets.GLITCHTIP_AUTH_TOKEN'));
  assert.equal(usesToken.length, 1);
  assert.match(usesToken[0], /sentry-cli sourcemaps upload/);
  assert.match(usesToken[0], /--no-rewrite/);
  assert.match(usesToken[0], /--wait/);
});
