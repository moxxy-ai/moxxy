/**
 * The runner the app starts with: the active workspace's active session, in
 * that session's folder. With no workspace picked yet (the first-run step was
 * skipped) that is the built-in Moxxy workspace — saved, brought to front and
 * given its folder — so the agent never works in whatever folder the app
 * process happened to start in.
 */

import { cwdForSession, type DeskStore } from './desks.js';
import { UNBOUND_ID } from './runner-pool.js';

export async function initialRunnerTarget(desks: DeskStore): Promise<{ id: string; cwd: string }> {
  const desk = (await desks.getActive()) ?? (await desks.ensureMoxxyWorkspace());
  // A workspace with no session yet keeps the unbound runner (its socket is the
  // one an external `moxxy tui` / attach finds), now in the workspace's folder.
  const id = desk.activeSessionId ?? UNBOUND_ID;
  return { id, cwd: cwdForSession(desk, desk.activeSessionId) };
}

/** The live sidebar follows a real session id. Never leave it on a deleted chat. */
export async function targetAfterRemoval(desks: DeskStore): Promise<{ id: string; cwd: string } | null> {
  const active = await desks.getActive();
  if (!active) return null;
  if (active.activeSessionId) return { id: active.activeSessionId, cwd: cwdForSession(active, active.activeSessionId) };
  const { desk, session } = await desks.createSession(active.id);
  return { id: session.id, cwd: cwdForSession(desk, session.id) };
}
