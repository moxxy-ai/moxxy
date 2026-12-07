/**
 * Multi-session commands — multiple conversations per desk.
 *
 * The {@link DeskStore} owns the persisted session registry (which
 * sessions exist under which desk + which is active); these handlers
 * keep the {@link RunnerPool} in step. The pool is keyed by SESSION id:
 * every session runs its own supervised `moxxy serve` whose sticky
 * MOXXY_SESSION_ID is the session id, so each conversation persists to
 * its own `~/.moxxy/sessions/<sessionId>.jsonl` and streams events
 * tagged with its own workspace-routing key. Switching sessions never
 * tears the others down — same model as switching desks.
 *
 * `session.newSession` (the `/new` reset of the CURRENT session) is
 * unchanged and lives in ./session.ts; `sessions.create` ADDS a
 * conversation instead.
 */

import type { RunnerPool } from '../runner-pool';
import { cwdForSession, type DeskStore } from '../desks';
import { broadcastHostEvent } from '../event-bus';
import { handle } from './shared';

export function registerSessionsHandlers(pool: RunnerPool, desks: DeskStore): void {
  // ---- Sessions (per-desk conversations) -----------------------------------

  // The registry derives names/first-prompts from the per-session files, so the
  // overview is returned as-is.
  handle('sessions.list', async (args) => desks.listSessions(args?.deskId));

  handle('sessions.create', async (args) => {
    const { desk, session } = await desks.createSession(args?.deskId, args?.name);
    // Spawn the session's runner eagerly so a follow-up setActive (the usual
    // next call from the UI) foregrounds an already-connecting supervisor.
    await pool.getOrCreate(session.id, cwdForSession(desk, session.id));
    await broadcastDesksChanged(desks);
    return session;
  });

  handle('sessions.setActive', async ({ id }) => {
    // Persist first (also makes the owning desk the active desk), then make
    // sure a runner exists before pointing the pool at it — pool.setActive
    // throws on unknown ids.
    const desk = await desks.setActiveSession(id);
    await pool.getOrCreate(id, cwdForSession(desk, id));
    pool.setActive(id);
    await broadcastDesksChanged(desks);
  });

  handle('sessions.remove', async ({ id }) => {
    // Tear the runner down FIRST so a dying child can't re-write the session
    // file after the registry erases it (single-source: erasing the file IS the
    // deletion). removeSession then deletes the file and seeds a fresh
    // replacement when it was the desk's last session.
    await pool.remove(id);
    const desk = await desks.removeSession(id);
    if (!desk) return;
    // If the removed session belonged to the ACTIVE desk, foreground the
    // desk's (possibly freshly-seeded) active session so the user never
    // lands on a dead pool id — pool.remove promotes an arbitrary entry.
    const active = await desks.getActive();
    if (active && active.id === desk.id) {
      if (desk.activeSessionId) {
        await pool.getOrCreate(desk.activeSessionId, cwdForSession(desk, desk.activeSessionId));
        pool.setActive(desk.activeSessionId);
      }
    }
    await broadcastDesksChanged(desks);
  });

  handle('sessions.rename', async ({ id, name }) => {
    const renamed = await desks.renameSession(id, name);
    await broadcastDesksChanged(desks);
    return renamed;
  });

  // Ensure a session's runner is started WITHOUT changing the active session.
  // Cross-chat routing uses this to bring up a target session's runner before
  // sending it a turn, so a session that was never foregrounded still runs.
  // Waits for the runner to actually connect (the supervisor spawns + connects
  // asynchronously), so a follow-up `session.runTurn` doesn't race the spawn.
  handle('session.ensureRunner', async ({ workspaceId }) => {
    const desk = await desks.deskForSession(workspaceId);
    if (!desk) throw new Error(`no desk for session ${workspaceId}`);
    const supervisor = await pool.getOrCreate(workspaceId, cwdForSession(desk, workspaceId));
    // Wait for the runner to connect (or fail) before returning, so the
    // caller's `session.runTurn` doesn't race the spawn.
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      const phase = supervisor.snapshot().phase.phase;
      if (phase === 'connected' || phase === 'cli-missing' || phase === 'failed') break;
      await new Promise((r) => setTimeout(r, 100));
    }
  });
}

async function broadcastDesksChanged(desks: DeskStore): Promise<void> {
  broadcastHostEvent('desks.changed', await desks.overview());
}
