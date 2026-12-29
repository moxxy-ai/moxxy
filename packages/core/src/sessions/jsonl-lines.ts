import { promises as fs } from 'node:fs';

const NEWLINE = 0x0a;
const DEFAULT_CHUNK_BYTES = 1024 * 1024;
const MIN_BUFFER_BYTES = 4 * 1024;

/** One line of a file as bytes, without its `\n`, and where it starts in the file. */
export interface LineBytes {
  readonly bytes: Buffer;
  readonly offset: number;
}

/**
 * The lines of a file, exactly as `readFile(file, 'utf8').split('\n')` gives
 * them, while holding one chunk and one line in memory instead of the whole
 * file. A session log can outgrow the longest string Node can build (~512 MiB),
 * and whole-file reads of many logs at once ran the runner out of memory.
 *
 * Splitting on the `\n` byte before decoding is safe: in UTF-8 that byte never
 * occurs inside a multi-byte character. Read errors (missing file, a directory)
 * reject the iteration, as `readFile` rejects.
 */
export async function* readLines(file: string, chunkBytes = DEFAULT_CHUNK_BYTES): AsyncGenerator<string> {
  for await (const line of readLineBytes(file, chunkBytes)) yield line.bytes.toString('utf8');
}

/**
 * {@link readLines} as bytes with their place in the file, for a reader that goes back to a line later.
 *
 * One buffer, no larger than the file needs, serves every read. The chat list
 * reads hundreds of small logs when the app opens, and in the desktop app on
 * Windows reserving a fresh chunk for each read took far longer than reading.
 */
export async function* readLineBytes(file: string, chunkBytes = DEFAULT_CHUNK_BYTES): AsyncGenerator<LineBytes> {
  const handle = await fs.open(file, 'r');
  try {
    const { size } = await handle.stat();
    const buffer = Buffer.allocUnsafe(Math.min(chunkBytes, Math.max(size, MIN_BUFFER_BYTES)));
    let pending: Buffer[] = [];
    let lineStart = 0;
    let position = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, position);
      if (bytesRead === 0) break;
      const chunk = buffer.subarray(0, bytesRead);
      let start = 0;
      for (let end = chunk.indexOf(NEWLINE); end !== -1; end = chunk.indexOf(NEWLINE, start)) {
        pending.push(chunk.subarray(start, end));
        yield { bytes: Buffer.concat(pending), offset: lineStart };
        pending = [];
        start = end + 1;
        lineStart = position + start;
      }
      // The next read writes over the buffer, so an unfinished line is copied out.
      if (start < chunk.length) pending.push(Buffer.from(chunk.subarray(start)));
      position += chunk.length;
    }
    yield { bytes: Buffer.concat(pending), offset: lineStart };
  } finally {
    await handle.close();
  }
}
