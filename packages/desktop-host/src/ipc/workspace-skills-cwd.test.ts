import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { workspaceCwdFor } from './workspace-fs';

const root = mkdtempSync(path.join(tmpdir(), 'moxxy-ws-cwd-'));

// The desk store's one read used here, as an in-memory overview of two real folders.
const desks = {
  overview: async () => ({
    activeId: 'a',
    desks: [
      { id: 'a', name: 'A', cwd: path.join(root, 'a'), sessions: [], activeSessionId: null },
      { id: 'b', name: 'B', cwd: root, sessions: [], activeSessionId: null },
    ],
  }),
};

describe('workspaceCwdFor', () => {
  it('is the folder of the named workspace, the active one without a name, and nothing for an unknown name', async () => {
    try {
      mkdirSync(path.join(root, 'a'));
      expect(await workspaceCwdFor(desks as never, 'b')).toBe(root);
      expect(await workspaceCwdFor(desks as never)).toBe(path.join(root, 'a'));
      expect(await workspaceCwdFor(desks as never, 'gone')).toBeUndefined();
    } finally {
      removeDirSync(root);
    }
  });
});
