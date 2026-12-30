import type { ChildProcess } from 'node:child_process';
import { spawnExecutableTarget, type ExecutableTarget } from '@moxxy/sdk/server';

const isDigit = (char: string | undefined): boolean => char !== undefined && char >= '0' && char <= '9';
const isLetter = (char: string | undefined): boolean =>
  char !== undefined && ((char >= 'a' && char <= 'z') || (char >= 'A' && char <= 'Z'));
const isPreRelease = (char: string | undefined): boolean => isDigit(char) || isLetter(char) || char === '.' || char === '-';

/**
 * The first `1.2.3` or `1.2.3-pre.4` in `text`. A walk over the characters,
 * not a regular expression: a search starting at every digit of a long run
 * of digits takes time quadratic in its length.
 */
export function parseVersion(text: string): string | null {
  for (let start = 0; start < text.length; start += 1) {
    if (!isDigit(text[start]) || isDigit(text[start - 1])) continue;
    let end = versionCoreEnd(text, start);
    if (end === null) continue;
    if (text[end] === '-' && isPreRelease(text[end + 1])) {
      end += 1;
      while (isPreRelease(text[end])) end += 1;
    }
    return text.slice(start, end);
  }
  return null;
}

/** Where `major.minor.patch` starting at `start` ends, or null when there is none. */
function versionCoreEnd(text: string, start: number): number | null {
  let at = start;
  for (let part = 0; part < 3; part += 1) {
    if (part > 0) {
      if (text[at] !== '.') return null;
      at += 1;
    }
    const digits = at;
    while (isDigit(text[at])) at += 1;
    if (at === digits) return null;
  }
  return at;
}

/** Negative when `a` is older than `b`; a pre-release comes before its release. */
export function compareVersions(a: string, b: string): number {
  const [coreA = '', preA] = splitPre(a);
  const [coreB = '', preB] = splitPre(b);
  const numsA = coreA.split('.').map(Number);
  const numsB = coreB.split('.').map(Number);
  for (let i = 0; i < Math.max(numsA.length, numsB.length); i += 1) {
    const diff = (numsA[i] ?? 0) - (numsB[i] ?? 0);
    if (diff !== 0) return diff;
  }
  if (preA === preB) return 0;
  if (preA === undefined) return 1;
  if (preB === undefined) return -1;
  return preA.localeCompare(preB, 'en', { numeric: true });
}

function splitPre(version: string): [string, string | undefined] {
  const at = version.indexOf('-');
  return at === -1 ? [version, undefined] : [version.slice(0, at), version.slice(at + 1)];
}

/** What a CLI answered when asked its version. */
export interface CliAnswer {
  readonly version: string | null;
  /** It ended with an error of its own, or the system cannot start such a file, so it does not work; one that is slow or says nothing may. */
  readonly failed: boolean;
}

/** What the CLI says its version is, or null when it prints none within `timeoutMs`. */
export async function readCliVersion(target: ExecutableTarget, timeoutMs?: number): Promise<string | null> {
  return (await askCliVersion(target, timeoutMs)).version;
}

export function askCliVersion(target: ExecutableTarget, timeoutMs = 10_000): Promise<CliAnswer> {
  let child: ChildProcess;
  try {
    child = spawnExecutableTarget(target, ['--version'], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  } catch {
    return Promise.resolve({ version: null, failed: true });
  }
  return new Promise((resolve) => {
    let out = '';
    let tooSlow = false;
    const timer = setTimeout(() => {
      tooSlow = true;
      child.kill();
    }, timeoutMs);
    child.stdout?.on('data', (chunk: Buffer) => {
      out += chunk.toString('utf8');
    });
    child.once('error', (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      // Its own fault, unlike a computer that has no process or open file left to give.
      resolve({ version: null, failed: err.code === 'ENOENT' || err.code === 'EACCES' });
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      const version = parseVersion(out);
      resolve({ version, failed: version === null && !tooSlow && code !== 0 });
    });
  });
}
