// Run on each release runner, before either installer or hot-update signing.
// Only the small ID index ships. The uploader works on a private staging copy.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UUID } from '../packages/desktop-ipc-contract/dist/telemetry.js';

const root = fileURLToPath(new URL('../apps/desktop/', import.meta.url));
const staging = process.argv[2];
if (!staging) throw new Error('Provide an empty staging directory outside the desktop.');
mkdirSync(staging);
const ids = { buildId: randomUUID() };
for (const dir of ['dist', 'dist-electron']) {
  for (const name of readdirSync(path.join(root, dir), { recursive: true })) {
    if (!/\.[cm]?js\.map$/.test(name)) continue;
    const rel = path.join(dir, name.slice(0, -4));
    const file = path.join(root, rel);
    const code = readFileSync(file, 'utf8');
    const map = readFileSync(file + '.map', 'utf8');
    const { debugId } = JSON.parse(map);
    if (!UUID.test(debugId) || !code.trimEnd().endsWith('//# debugId=' + debugId)) {
      throw new Error('Missing or mismatched debug ID for ' + rel);
    }
    ids['app:///' + rel.split(path.sep).join('/')] = debugId;
    const target = path.join(staging, rel);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, code);
    writeFileSync(target + '.map', map);
  }
}
const index = path.join(root, 'dist-electron/main/debug-ids.json');
writeFileSync(index + '.tmp', JSON.stringify(ids));
renameSync(index + '.tmp', index);
