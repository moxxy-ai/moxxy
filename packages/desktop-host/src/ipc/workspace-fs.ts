/**
 * Workspace filesystem browsing.
 *
 * `workspace.listDir` resolves the requested directory against the
 * targeted desk's cwd (looked up by workspace id so background
 * workspaces can be browsed too); {@link listDir} enforces the "stay
 * below the cwd" guard so the renderer can never traverse out of the
 * workspace.
 */

import { cwdForSession, type DeskStore } from '../desks';
import { handle } from './shared';

/**
 * Resolve a workspace id to its cwd. The routing id is a SESSION id (the pool
 * key), so match a desk by id OR by owning the session — first sessions share
 * their desk's id, so both arms hit. Falls back to the active desk, then
 * `process.cwd()`. Exported so the git handlers resolve cwd identically.
 */
export async function cwdForWorkspace(desks: DeskStore, workspaceId?: string): Promise<string> {
  // Resolve from a SINGLE derive (overview): the id/session match and the
  // active-desk fallback both come out of the same view, so the common
  // Files-pane path (git.isRepo + git.status back-to-back) doesn't re-derive
  // two or three times per render.
  const { desks: list, activeId } = await desks.overview();
  const desk =
    list.find((d) => d.id === workspaceId || d.sessions.some((s) => s.id === workspaceId)) ??
    list.find((d) => d.id === activeId) ??
    null;
  return desk ? cwdForSession(desk, workspaceId) : process.cwd();
}

/** The folder of the named workspace, or of the one on screen without a name; undefined when there is none (no fallback to the app's own cwd). */
export async function workspaceCwdFor(desks: DeskStore, workspaceId?: string): Promise<string | undefined> {
  const { desks: list, activeId } = await desks.overview();
  const desk = list.find((d) => d.id === (workspaceId ?? activeId));
  return desk ? cwdForSession(desk, undefined) : undefined;
}

export function registerWorkspaceFsHandlers(desks: DeskStore): void {
  // ---- Workspace filesystem browsing --------------------------------------

  handle('workspace.listDir', async ({ workspaceId, path: relPath }) => {
    const { listDir } = await import('../workspace-fs');
    const cwd = await cwdForWorkspace(desks, workspaceId);
    return listDir(cwd, relPath);
  });

  handle('workspace.readFile', async ({ workspaceId, path: relPath, force }) => {
    const { readFile } = await import('../workspace-fs');
    const cwd = await cwdForWorkspace(desks, workspaceId);
    return readFile(cwd, relPath, { force });
  });
}
