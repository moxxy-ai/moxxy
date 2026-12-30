import { open, readdir, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod/v3';
import { fieldOf, nothingStandsUnderName, sessionFileName, type SessionVerdict } from '@moxxy/agent-connection-kit';

const CHUNK_BYTES = 64 * 1024;
const LONGEST_LINE_BYTES = 64 * 1024 * 1024;
const LINE_END = 0x0a;

/** A line that belongs to the conversation itself and not to one of Claude's helpers. */
const messageSchema = z.object({
  type: z.enum(['user', 'assistant', 'system']),
  isSidechain: z.unknown().refine((isHelpers) => isHelpers !== true),
});

/** Looks for the saved session on disk, because Claude is only started once this is known. */
export async function claudeSavedSession(
  sessionId: string,
  configFolder: string,
): Promise<'there' | SessionVerdict> {
  const fileName = sessionFileName(sessionId, '.jsonl');
  if (fileName === undefined) return 'unusable';
  const projects = join(configFolder, 'projects');
  try {
    return await lookInEach(projects, await readdir(projects), fileName);
  } catch (error) {
    return fieldOf(error, 'code') === 'ENOENT' && (await nothingStandsUnderName(projects)) ? 'missing' : 'unclear';
  }
}

async function lookInEach(
  projects: string,
  folders: ReadonlyArray<string>,
  fileName: string,
): Promise<'there' | SessionVerdict> {
  let verdict: SessionVerdict = 'missing';
  for (const folder of folders) {
    const found = await lookIn(join(projects, folder), fileName);
    if (found === 'there') return 'there';
    if (found === 'unclear' || verdict === 'missing') verdict = found;
  }
  return verdict;
}

async function lookIn(folder: string, fileName: string): Promise<'there' | SessionVerdict> {
  try {
    return await readSession(join(folder, fileName));
  } catch (error) {
    const code = fieldOf(error, 'code');
    return code === 'ENOENT' || code === 'ENOTDIR' ? confirmMissing(folder, fileName) : 'unclear';
  }
}

/** A file that could not be found is only missing when the folder can show that it does not have it. */
async function confirmMissing(folder: string, fileName: string): Promise<SessionVerdict> {
  try {
    return (await readdir(folder)).includes(fileName) ? 'unclear' : 'missing';
  } catch (error) {
    const isStrayFile = fieldOf(error, 'code') === 'ENOTDIR';
    return isStrayFile ? 'missing' : 'unclear';
  }
}

async function readSession(path: string): Promise<'there' | 'unusable' | 'unclear'> {
  const file = await open(path, 'r');
  try {
    let verdict: 'unusable' | 'unclear' = 'unusable';
    for await (const line of linesOf(file)) {
      if (line === 'too long') verdict = 'unclear';
      else if (isMessage(line)) return 'there';
    }
    return verdict;
  } finally {
    await file.close();
  }
}

function isMessage(line: Buffer): boolean {
  try {
    return messageSchema.safeParse(JSON.parse(line.toString('utf8'))).success;
  } catch {
    return false;
  }
}

async function* linesOf(file: FileHandle): AsyncGenerator<Buffer | 'too long'> {
  const chunk = Buffer.alloc(CHUNK_BYTES);
  const line = new Line();
  for (;;) {
    const { bytesRead } = await file.read(chunk, 0, CHUNK_BYTES, null);
    if (bytesRead === 0) break;
    const bytes = chunk.subarray(0, bytesRead);
    let start = 0;
    for (let end = bytes.indexOf(LINE_END); end !== -1; end = bytes.indexOf(LINE_END, start)) {
      line.add(bytes.subarray(start, end));
      yield line.take();
      start = end + 1;
    }
    line.add(bytes.subarray(start));
  }
  yield line.take();
}

/** Gathers one line. Keeps nothing of a line that cannot hold an object or is too long. */
class Line {
  private parts: Buffer[] = [];
  private size = 0;
  private holdsNoObject = false;

  add(part: Buffer): void {
    const [first] = part;
    if (first === undefined) return;
    if (this.size === 0) this.holdsNoObject = !'{ \t'.includes(String.fromCharCode(first));
    this.size += part.length;
    if (this.holdsNoObject) return;
    if (this.size > LONGEST_LINE_BYTES) this.parts = [];
    else this.parts.push(Buffer.from(part));
  }

  take(): Buffer | 'too long' {
    const isTooLong = !this.holdsNoObject && this.size > LONGEST_LINE_BYTES;
    const line = Buffer.concat(this.parts);
    this.parts = [];
    this.size = 0;
    this.holdsNoObject = false;
    return isTooLong ? 'too long' : line;
  }
}
