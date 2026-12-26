import { open } from 'node:fs/promises';
import { stripVTControlCharacters } from 'node:util';
import { AGENT_WORK_OUTPUT_LIMIT } from '@moxxy/sdk';

/**
 * What a command printed, as text to read: no colours or cursor moves, a
 * progress line as it stands now, and, when its beginning is `cut` off, from
 * the first whole line.
 */
export function commandOutput(printed: string, cut = false): string {
  const text = stripVTControlCharacters(printed).replaceAll('\r\n', '\n');
  const firstLine = text.indexOf('\n');
  const whole = cut && firstLine !== -1 && firstLine < text.length - 1 ? text.slice(firstLine + 1) : text;
  return whole.split('\n').map(asItStands).join('\n');
}

/** A line a command wrote over itself (a progress bar), as it reads after the last write. */
function asItStands(line: string): string {
  return line.includes('\r') ? (line.split('\r').findLast((written) => written !== '') ?? '') : line;
}

/** The end of the file a command prints to: what it printed last says how it goes. */
export async function readOutputEnd(file: string): Promise<string> {
  const handle = await open(file, 'r');
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, AGENT_WORK_OUTPUT_LIMIT);
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, size - length);
    return commandOutput(buffer.toString('utf8', 0, bytesRead), size > length);
  } finally {
    await handle.close();
  }
}

/** The end of an output that comes in pieces; what is older than its end is let go. */
export class OutputTail {
  private printed = '';
  private cut = false;

  add(piece: string): void {
    this.printed += piece;
    if (this.printed.length <= AGENT_WORK_OUTPUT_LIMIT) return;
    this.printed = this.printed.slice(-AGENT_WORK_OUTPUT_LIMIT);
    this.cut = true;
  }

  get text(): string {
    return commandOutput(this.printed, this.cut);
  }
}
