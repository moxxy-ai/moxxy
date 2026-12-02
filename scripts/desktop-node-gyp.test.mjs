import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

test('desktop native rebuild can download and install Node headers with the bundled dependency versions', async (t) => {
  const desktop = createRequire(new URL('../apps/desktop/package.json', import.meta.url));
  const builder = createRequire(desktop.resolve('electron-builder'));
  const appBuilder = createRequire(builder.resolve('app-builder-lib'));
  const rebuild = createRequire(appBuilder.resolve('@electron/rebuild'));
  const gyp = createRequire(rebuild.resolve('node-gyp/package.json'));
  const { create } = gyp('tar');

  const root = await mkdtemp(path.join(tmpdir(), 'moxxy-node-gyp-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const version = process.versions.node;
  const archiveName = `node-v${version}-headers.tar.gz`;
  const archiveDir = `node-v${version}`;
  const include = path.join(root, archiveDir, 'include', 'node');
  const header = '#define MOXXY_NODE_GYP_FIXTURE 1\n';
  await mkdir(include, { recursive: true });
  await writeFile(path.join(include, 'node.h'), header);
  const archivePath = path.join(root, archiveName);
  await create({ cwd: root, file: archivePath, gzip: true }, [archiveDir]);

  const files = new Map([
    [archiveName, await readFile(archivePath)],
    [`win-${process.arch}/node.lib`, Buffer.from('node-gyp library fixture')],
  ]);
  const checksums = [...files].map(([name, data]) =>
    `${createHash('sha256').update(data).digest('hex')}  ${name}`,
  );
  files.set('SHASUMS256.txt', Buffer.from(checksums.join('\n') + '\n'));
  const prefix = `/v${version}/`;
  const server = createServer((request, response) => {
    const url = request.url ?? '';
    const data = url.startsWith(prefix) ? files.get(url.slice(prefix.length)) : undefined;
    if (!data) {
      response.writeHead(404).end();
      return;
    }
    response.end(data);
  });
  t.after(async () => {
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  const devdir = path.join(root, 'headers');
  await execFileAsync(process.execPath, [
    gyp.resolve('./bin/node-gyp.js'), 'install', '--devdir', devdir,
    '--target', version, '--dist-url', `http://127.0.0.1:${address.port}`, '--noproxy', '127.0.0.1',
  ], { cwd: root, timeout: 15_000 });
  assert.equal(await readFile(path.join(devdir, version, 'include', 'node', 'node.h'), 'utf8'), header);
  if (process.platform === 'win32') {
    assert.equal(await readFile(path.join(devdir, version, process.arch, 'node.lib'), 'utf8'), 'node-gyp library fixture');
  }
});
