import { readdir } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { fieldOf } from './return-to-session.js';

/**
 * Whether a folder that cannot be found is really not there, because the folder above lists nothing under its name.
 * A link to a disk that is not connected is still listed. Where nothing can be listed, nothing is proven.
 */
export async function nothingStandsUnderName(folder: string): Promise<boolean> {
  const parent = dirname(folder);
  if (parent === folder) return false;
  try {
    const name = basename(folder).toLowerCase();
    return !(await readdir(parent)).some((entry) => entry.toLowerCase() === name);
  } catch (error) {
    return fieldOf(error, 'code') === 'ENOENT' && nothingStandsUnderName(parent);
  }
}
