/**
 * Takes out of the plugin seed the files only a developer's tools read: source
 * maps, TypeScript sources and type declarations. They were six in ten of the
 * files the desktop copies and checks after an update, and on Windows the
 * antivirus goes through each one.
 *
 * The declarations of our own packages stay: a plugin written on the person's
 * machine is written against them.
 */
import { readdir, rm, rmdir } from 'node:fs/promises';
import * as path from 'node:path';

const SOURCE_MAP = /\.map$/;
const DECLARATION = /\.d\.[cm]?ts$/;
const TYPESCRIPT = /\.[cm]?tsx?$/;

/** Trims every package of `<seedDir>/node_modules`; returns how many files went. */
export async function trimSeed(seedDir) {
  let removed = 0;
  async function trim(dir, own) {
    const entries = await readdir(dir, { withFileTypes: true });
    let left = entries.length;
    for (const entry of entries) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        // A dependency nested in one of our packages is not ours.
        if (await trim(file, entry.name === '@moxxy' || (own && entry.name !== 'node_modules'))) left -= 1;
      } else if (entry.isFile() && isDeveloperOnly(entry.name, own)) {
        await rm(file);
        removed += 1;
        left -= 1;
      }
    }
    if (entries.length === 0 || left > 0) return false;
    await rmdir(dir);
    return true;
  }
  await trim(path.join(seedDir, 'node_modules'), false);
  return { removed };
}

function isDeveloperOnly(name, own) {
  if (SOURCE_MAP.test(name)) return true;
  if (DECLARATION.test(name)) return !own;
  return TYPESCRIPT.test(name);
}
