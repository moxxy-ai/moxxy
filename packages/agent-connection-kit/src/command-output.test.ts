import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AGENT_WORK_OUTPUT_LIMIT } from '@moxxy/sdk';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { OutputTail, commandOutput, readOutputEnd } from './command-output.js';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removeDirSync(dir);
});
function fileWith(text: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'moxxy-output-'));
  dirs.push(dir);
  const file = join(dir, 'task.output');
  writeFileSync(file, text);
  return file;
}

describe('what a command printed, as text to read', () => {
  it('has no colours, titles or cursor moves', () => {
    expect(commandOutput('\u001b[32mready\u001b[0m in 5 ms\u001b[2K\n\u001b]0;dev server\u0007done\n')).toBe('ready in 5 ms\ndone\n');
    expect(commandOutput('\u001b]2;C:\\work - dev\u001b\\ready at \u001b]8;;http://localhost:5173/\u0007localhost\u001b]8;;\u0007\n')).toBe('ready at localhost\n');
  });

  it('shows a progress line as it stands now, and Windows line ends as plain ones', () => {
    expect(commandOutput('10%\r50%\r100%\nsaved\r\n')).toBe('100%\nsaved\n');
    expect(commandOutput('installing\n10%\r50%\r')).toBe('installing\n50%');
  });

  it('starts at a whole line when its beginning is cut off', () => {
    expect(commandOutput('lf a line\nwhole line\n', true)).toBe('whole line\n');
    expect(commandOutput('one endless line', true)).toBe('one endless line');
    expect(commandOutput('the only line\n', true)).toBe('the only line\n');
  });
});

describe('the end of a command output file', () => {
  it('is the whole file while it is short', async () => {
    expect(await readOutputEnd(fileWith('compiling\nready\n'))).toBe('compiling\nready\n');
  });

  it('is its last lines when it is long', async () => {
    const lines = Array.from({ length: 2000 }, (_, i) => `line ${i} żółw`);
    const end = await readOutputEnd(fileWith(`${lines.join('\n')}\n`));

    expect(Buffer.byteLength(end)).toBeLessThanOrEqual(AGENT_WORK_OUTPUT_LIMIT);
    expect(end.endsWith('line 1999 żółw\n')).toBe(true);
    expect(lines).toContain(end.split('\n')[0]);
  });
});

describe('the output of a command that comes in pieces', () => {
  it('joins the pieces, also a colour code split between two', () => {
    const tail = new OutputTail();
    tail.add('com');
    tail.add('piling\n\u001b[3');
    tail.add('2mready\u001b[0m\n');

    expect(tail.text).toBe('compiling\nready\n');
  });

  it('keeps only its end, from a whole line', () => {
    const tail = new OutputTail();
    for (let i = 0; i < 5000; i += 1) tail.add(`line ${i}\n`);

    expect(tail.text.length).toBeLessThanOrEqual(AGENT_WORK_OUTPUT_LIMIT);
    expect(tail.text.length).toBeGreaterThan(AGENT_WORK_OUTPUT_LIMIT / 2);
    expect(tail.text).toMatch(/^line \d+\n/);
    expect(tail.text.endsWith('line 4999\n')).toBe(true);
  });
});
