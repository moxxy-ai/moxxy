import { fstatSync, promises as fs, readdirSync, statSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { readLineBytes, readLines } from './jsonl-lines.js';

// readLines must hand back exactly what `readFile(file, 'utf8').split('\n')`
// did, whatever the chunk size, so the session readers built on it keep their
// results byte for byte while holding only one chunk and one line in memory.

const tempDirs: string[] = [];
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => removeDir(dir)));
});

async function fileWith(bytes: Uint8Array): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'moxxy-lines-'));
  tempDirs.push(dir);
  const file = path.join(dir, 'log.jsonl');
  await fs.writeFile(file, bytes);
  return file;
}

async function collect(lines: AsyncIterable<string>): Promise<string[]> {
  const out: string[] = [];
  for await (const line of lines) out.push(line);
  return out;
}

/** Small deterministic PRNG so the fuzz cases are the same on every run. */
function prng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const enc = (text: string): Uint8Array => new TextEncoder().encode(text);

const CASES: Record<string, Uint8Array> = {
  empty: new Uint8Array(0),
  'only newline': enc('\n'),
  'two newlines': enc('\n\n'),
  'no trailing newline': enc('{"a":1}\n{"b":2}'),
  'trailing newline': enc('{"a":1}\n{"b":2}\n'),
  crlf: enc('{"a":1}\r\n{"b":2}\r\n'),
  'lone carriage return': enc('{"a":1}\r{"b":2}\n'),
  bom: enc('﻿{"a":1}\n'),
  'polish and emoji': enc('{"t":"Zażółć gęślą jaźń 🚀🇵🇱"}\n{"t":"中文"}\n'),
  'invalid utf-8 before a newline': Uint8Array.from([0x7b, 0xe2, 0x0a, 0xf0, 0x9f, 0x0a, 0xff, 0x7d]),
  'multibyte split by every chunk size': enc('ą'.repeat(50) + '\n' + '🚀'.repeat(50)),
  'long line': enc('{"output":"' + 'x'.repeat(300_000) + '"}\n{"next":true}\n'),
};

function fuzzCase(seed: number): Uint8Array {
  const next = prng(seed);
  const bytes = new Uint8Array(2000);
  for (let i = 0; i < bytes.length; i += 1) {
    const r = next();
    bytes[i] = r < 0.08 ? 0x0a : r < 0.12 ? 0x0d : r < 0.3 ? 0x80 + Math.floor(next() * 0x80) : Math.floor(next() * 256);
  }
  return bytes;
}
for (let seed = 1; seed <= 20; seed += 1) CASES[`fuzz ${seed}`] = fuzzCase(seed);

const CHUNK_SIZES = [1, 2, 3, 5, 7, 64, 4096, undefined];

describe('readLines', () => {
  for (const [name, bytes] of Object.entries(CASES)) {
    it(`matches readFile + split for: ${name}`, async () => {
      const file = await fileWith(bytes);
      const expected = (await fs.readFile(file, 'utf8')).split('\n');
      // Byte-sized reads cover UTF-8 boundaries in the small fixtures. The
      // long-line case needs many chunks, not 300,000 individual disk reads.
      const sizes = bytes.length > 64 * 1024 ? [64, 4096, undefined] : CHUNK_SIZES;
      for (const size of sizes) {
        expect({ size, lines: await collect(readLines(file, size)) }).toEqual({ size, lines: expected });
      }
    });
  }

  it('rejects for a missing file, like readFile', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'moxxy-lines-'));
    tempDirs.push(dir);
    await expect(collect(readLines(path.join(dir, 'missing.jsonl')))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rejects for a directory, like readFile', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'moxxy-lines-'));
    tempDirs.push(dir);
    await expect(collect(readLines(dir))).rejects.toMatchObject({ code: 'EISDIR' });
  });

  it('gives each line its place in the file, whatever the chunk size', async () => {
    const text = 'first\nsecond line ż\n\n{"x":1}\nlast';
    const file = await fileWith(enc(text));
    const whole = Buffer.from(text);
    for (const size of [1, 3, 7, undefined]) {
      for await (const line of readLineBytes(file, size)) {
        expect(whole.subarray(line.offset, line.offset + line.bytes.length).equals(line.bytes)).toBe(true);
      }
      const offsets: number[] = [];
      for await (const line of readLineBytes(file, size)) offsets.push(line.offset);
      expect(offsets).toEqual([0, 6, 21, 22, 30]);
    }
  });

  // Reserving memory is slow in the desktop app on Windows, and a chunk per read
  // (two reads or more a file) made up much of its launch with many chats.
  describe('the memory it reserves', () => {
    afterEach(() => vi.restoreAllMocks());

    /** Bytes asked for in blocks of their own, not cut from Node's shared pool. */
    async function reservedWhile(read: () => Promise<unknown>): Promise<number> {
      const own = [vi.spyOn(Buffer, 'allocUnsafeSlow'), vi.spyOn(Buffer, 'alloc')];
      const pooledWhenSmall = vi.spyOn(Buffer, 'allocUnsafe');
      await read();
      const sizes = [
        ...own.flatMap((spy) => spy.mock.calls.map(([size]) => size)),
        ...pooledWhenSmall.mock.calls.map(([size]) => size).filter((size) => size >= Buffer.poolSize / 2),
      ];
      const bytes = sizes.reduce((sum, size) => sum + size, 0);
      vi.restoreAllMocks();
      return bytes;
    }

    it('follows the size of a small file', async () => {
      const file = await fileWith(enc('{"a":1}\n{"b":2}\n'));

      expect(await reservedWhile(() => collect(readLines(file)))).toBeLessThan(128 * 1024);
    });

    it('is one chunk for a file of many chunks', async () => {
      const chunk = 64 * 1024;
      const file = await fileWith(enc('{"a":1}\n'.repeat(chunk)));

      expect(await reservedWhile(() => collect(readLines(file, chunk)))).toBeLessThan(2 * chunk);
    });
  });

  it('keeps a line as it was while the next ones are read', async () => {
    const file = await fileWith(enc('first\nsecond\nthird\nfourth'));
    const lines: Buffer[] = [];
    for await (const { bytes } of readLineBytes(file, 4)) lines.push(bytes);

    expect(lines.map(String)).toEqual(['first', 'second', 'third', 'fourth']);
  });

  // Windows cannot delete or replace a file that is still open.
  it.skipIf(process.platform === 'win32')('lets go of the file when the reader stops early', async () => {
    const file = await fileWith(enc('first\nsecond\n'));
    let openWhileReading = 0;
    for await (const line of readLines(file)) {
      openWhileReading = timesOpen(file);
      if (line === 'first') break;
    }

    expect({ openWhileReading, openAfter: timesOpen(file) }).toEqual({ openWhileReading: 1, openAfter: 0 });
  });
});

/** How many of this process's open files are `file`. */
function timesOpen(file: string): number {
  const { dev, ino } = statSync(file);
  return readdirSync('/dev/fd').filter((fd) => {
    try {
      const open = fstatSync(Number(fd));
      return open.dev === dev && open.ino === ino;
    } catch {
      return false;
    }
  }).length;
}
