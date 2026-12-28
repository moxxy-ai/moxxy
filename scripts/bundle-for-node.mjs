#!/usr/bin/env node
/**
 * Give Node a library in one file instead of its hundred: `dist/node/all.js`
 * holds the code, and a small file per export passes on its part of it.
 *
 * Every chat is a process that loads the SDK and a few shared libraries. Right
 * after a computer starts, Windows checks each file on its first read, so the
 * number of files, not their size, decided how long a chat took to open.
 *
 * Runs after `tsc` in a library's own build:
 *   tsc -p tsconfig.json && node ../../scripts/bundle-for-node.mjs [--inline <dependency>]
 *
 * A library names the files in `package.json#exports`, under the `node`
 * condition. The separate files `tsc` wrote stay for everyone else: a browser
 * or mobile build leaves out what it does not use file by file.
 */
import { readFileSync, realpathSync } from 'node:fs';
import { readFile, readdir, rm, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';

const OUT = 'dist/node';
const SHARED = 'all.js';

export async function bundleForNode(dir, { inline = [] } = {}) {
  const manifest = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const entries = Object.values(manifest.exports)
    .filter((entry) => entry.node)
    .map((entry) => ({ from: path.posix.normalize(entry.import), to: path.posix.normalize(entry.node.import) }));
  const external = Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies, ...manifest.optionalDependencies })
    .filter((name) => !inline.includes(name))
    .flatMap((name) => [name, `${name}/*`]);
  const options = {
    absWorkingDir: dir,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    external,
    metafile: true,
    logLevel: 'silent',
    plugins: [staysWhereItIs(dir)],
  };

  const { metafile } = await build({ ...options, entryPoints: entries.map(({ from }) => from), outdir: OUT, outbase: 'dist', write: false });
  const exported = new Map(Object.values(metafile.outputs).map((output) => [output.entryPoint, output.exports]));
  const shared = (index, name) => `e${index}_${name}`;
  const list = (index, line) => exported.get(entries[index].from).map(line).join(', ');

  await rm(path.join(dir, OUT), { recursive: true, force: true });
  await build({
    ...options,
    stdin: {
      contents: entries.map(({ from }, index) => `export { ${list(index, (name) => `${name} as ${shared(index, name)}`)} } from './${from}';`).join('\n'),
      resolveDir: dir,
    },
    outfile: path.posix.join(OUT, SHARED),
    keepNames: true,
    sourcemap: true,
    banner: { js: await banner(dir, inline) },
  });
  for (const [index, { to }] of entries.entries()) {
    const target = path.join(dir, to);
    const all = path.posix.relative(path.posix.dirname(to), path.posix.join(OUT, SHARED));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, `export { ${list(index, (name) => `${shared(index, name)} as ${name}`)} } from '${all.startsWith('.') ? all : `./${all}`}';\n`);
  }
}

/** A file that finds others by its own address would look in the wrong folder. */
function staysWhereItIs(dir) {
  return {
    name: 'stays-where-it-is',
    setup: ({ onLoad }) => onLoad({ filter: /\.js$/ }, async ({ path: file }) => {
      const own = !path.relative(dir, file).split(path.sep).includes('node_modules');
      if (!own || !/\bimport\.meta\b/.test(await readFile(file, 'utf8'))) return undefined;
      return { errors: [{ text: `${path.relative(dir, file)} uses import.meta, so it cannot move into ${OUT}` }] };
    }),
  };
}

/** The licence of every library taken in, and the `require` a CommonJS one calls for Node's own modules. */
async function banner(dir, inline) {
  if (inline.length === 0) return '';
  const notices = await Promise.all(inline.map(async (name) => {
    const from = path.join(dir, 'node_modules', name);
    const { version } = JSON.parse(await readFile(path.join(from, 'package.json'), 'utf8'));
    const licence = (await readdir(from)).find((file) => /^licen[cs]e(\.|$)/i.test(file));
    if (!licence) throw new Error(`${name} has no licence file to keep beside its code`);
    const text = (await readFile(path.join(from, licence), 'utf8')).trim().replaceAll('*/', '* /');
    return `/*!\n * Contains ${name} ${version}:\n *\n${text.split(/\r?\n/).map((line) => ` * ${line}`.trimEnd()).join('\n')}\n */`;
  }));
  return [
    ...notices,
    "import { createRequire as __createRequire } from 'node:module';",
    'const require = __createRequire(import.meta.url);',
  ].join('\n');
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { inline: { type: 'string', multiple: true } } });
  await bundleForNode(process.cwd(), values);
}
