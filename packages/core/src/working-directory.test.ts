import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod/v3';
import { asToolCallId, defineTool, workingDirectorySwitch, type MoxxyEvent } from '@moxxy/sdk';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { Session } from './session.js';

let workspace: string;
let outside: string;
let session: Session | undefined;

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'moxxy-workspace-'));
  outside = await mkdtemp(join(tmpdir(), 'moxxy-copy-'));
  await writeFile(join(workspace, 'notes.txt'), 'workspace');
  await writeFile(join(outside, 'notes.txt'), 'copy');
});

afterEach(async () => {
  await session?.close();
  session = undefined;
  await removeDir(workspace);
  await removeDir(outside);
});

function newSession(): Session {
  session = new Session({ cwd: workspace, silent: true });
  return session;
}

describe('the folder a conversation works in', () => {
  it('is the workspace folder until the person gives the conversation its own', async () => {
    const s = newSession();
    expect(s.getInfo().workingDirectory).toBeNull();

    await s.setWorkingDirectory(outside);
    expect(s.getInfo().workingDirectory).toBe(outside);

    await s.setWorkingDirectory(null);
    expect(s.getInfo().workingDirectory).toBeNull();
  });

  it('records each choice in the conversation log, so every client sees one state', async () => {
    const s = newSession();
    const seen: MoxxyEvent[] = [];
    s.log.subscribe((e) => {
      seen.push(e);
    });

    await s.setWorkingDirectory(outside);
    await s.setWorkingDirectory(outside);
    await s.setWorkingDirectory(null);

    expect(seen.map(workingDirectorySwitch)).toEqual([outside, null]);
  });

  it('keeps the full path as chosen and takes the workspace folder itself as no choice', async () => {
    const s = newSession();
    await s.setWorkingDirectory(`${outside}/`);
    expect(s.getInfo().workingDirectory).toBe(outside);

    await s.setWorkingDirectory(workspace);
    expect(s.getInfo().workingDirectory).toBeNull();
  });

  it('refuses a relative path, a missing folder and a file', async () => {
    const s = newSession();
    await expect(s.setWorkingDirectory('copy')).rejects.toThrow(/full path/);
    await expect(s.setWorkingDirectory(join(outside, 'missing'))).rejects.toThrow(/does not exist/);
    await expect(s.setWorkingDirectory(join(outside, 'notes.txt'))).rejects.toThrow(/not a folder/);
    expect(s.getInfo().workingDirectory).toBeNull();
  });
});

describe('a standing allowance scoped to the workspace, in a conversation with its own folder', () => {
  function sessionWithScopedRead() {
    const s = newSession();
    s.tools.register(
      defineTool({
        name: 'ScopedRead',
        description: 'test read',
        inputSchema: z.object({ file_path: z.string() }),
        permission: { action: 'allow', workspace: { pathInputs: [{ key: 'file_path' }] } },
        handler: () => 'ok',
      }),
    );
    const prompted = vi.fn(async () => ({ mode: 'deny' as const, reason: 'person said no' }));
    s.setPermissionResolver({ name: 'prompt', check: prompted });
    const read = (cwd: string | undefined) =>
      s.resolver.check(
        { callId: asToolCallId('r'), name: 'ScopedRead', input: { file_path: 'notes.txt' } },
        { sessionId: String(s.id), ...(cwd ? { cwd } : {}) },
      );
    return { read, prompted };
  }

  it('asks about a relative path that runs in a folder outside the workspace', async () => {
    // The workspace has a notes.txt too: checking the path against the
    // workspace while the tool opens the copy's would allow an outside read.
    const { read, prompted } = sessionWithScopedRead();

    expect((await read(outside)).mode).toBe('deny');
    expect(prompted).toHaveBeenCalledOnce();
  });

  it('still allows a relative path in the workspace folder, or in a folder inside it', async () => {
    const inner = join(workspace, 'copy');
    await mkdir(inner);
    await writeFile(join(inner, 'notes.txt'), 'inner copy');
    const { read, prompted } = sessionWithScopedRead();

    expect((await read(undefined)).mode).toBe('allow');
    expect((await read(inner)).mode).toBe('allow');
    expect(prompted).not.toHaveBeenCalled();
  });
});
