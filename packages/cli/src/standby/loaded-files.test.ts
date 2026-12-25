import { execFile } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { removeDir } from '@moxxy/vitest-preset/fs';

const TRACKER = new URL('./loaded-files.ts', import.meta.url).href;
/** Makes this Node one of the versions whose `node:module` has no `registerHooks`. */
const WITHOUT_HOOKS = `data:text/javascript,${encodeURIComponent(`
  import { registerHooks } from 'node:module';
  const older = 'data:text/javascript,export default {}';
  registerHooks({
    resolve: (name, context, next) => (name === 'node:module' ? { url: older, shortCircuit: true } : next(name, context)),
  });
`)}`;
let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'loaded-files-'));
  await writeFile(path.join(dir, 'package.json'), '{"type":"module"}');
  await writeFile(path.join(dir, 'entry.js'), "import './helper.js'; import './old.cjs';\n");
  await writeFile(path.join(dir, 'helper.js'), 'export const n = 1;\n');
  await writeFile(path.join(dir, 'old.cjs'), "require('./deep.cjs');\n");
  await writeFile(path.join(dir, 'deep.cjs'), 'module.exports = 1;\n');
  await writeFile(path.join(dir, 'later.js'), 'export const n = 1;\n');
  await writeFile(path.join(dir, 'before.js'), 'export const n = 1;\n');
});

afterEach(() => removeDir(dir));

async function run(code: string, ...options: string[]): Promise<unknown> {
  const { stdout } = await promisify(execFile)(process.execPath, [...options, '--input-type=module', '-e', code]);
  return JSON.parse(stdout) as unknown;
}

/** Loads `entry.js` while tracking in a process of its own, runs `then`, and says whether anything changed. */
function changedAfter(then: string): Promise<unknown> {
  return run(`
    import { rmSync, writeFileSync } from 'node:fs';
    import path from 'node:path';
    const { trackLoadedFiles } = await import(${JSON.stringify(TRACKER)});
    const file = (name) => path.join(${JSON.stringify(dir)}, name);
    const load = (name) => import(${JSON.stringify(pathToFileURL(dir).href)} + '/' + name);
    const files = trackLoadedFiles([file('before.js')]);
    await load('entry.js');
    ${then}
    console.log(JSON.stringify(files.changed()));
  `);
}

describe('trackLoadedFiles', () => {
  it('reports no change while the files stay as they were loaded', async () => {
    expect(await changedAfter('')).toBe(false);
  });

  it.each(['entry.js', 'helper.js', 'old.cjs', 'deep.cjs', 'before.js'])('notices a new %s', async (name) => {
    expect(await changedAfter(`writeFileSync(file('${name}'), '// another version');`)).toBe(true);
  });

  it('notices a file that is gone', async () => {
    expect(await changedAfter("rmSync(file('helper.js'));")).toBe(true);
  });

  it('leaves alone what was loaded after it stopped', async () => {
    expect(await changedAfter("files.stop(); await load('later.js'); writeFileSync(file('later.js'), '//');")).toBe(false);
  });

  it('can be imported on a Node without registerHooks, and refuses to track there', async () => {
    const code = `
      const { trackLoadedFiles } = await import(${JSON.stringify(TRACKER)});
      try { trackLoadedFiles([]); } catch (err) { console.log(JSON.stringify(err.message)); }
    `;

    expect(await run(code, '--import', WITHOUT_HOOKS)).toContain('module.registerHooks');
  });
});
