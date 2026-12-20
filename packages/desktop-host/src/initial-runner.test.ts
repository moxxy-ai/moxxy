/**
 * Which runner the app starts with. With no workspace picked (the first-run
 * step was skipped) it used to start in whatever folder the app process ran
 * from — the repo in dev, `/` for an app opened from Finder — so the agent
 * worked there. It now starts in the Moxxy workspace's own folder.
 */
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { MOXXY_WORKSPACE_ID, WorkspaceRegistry } from './desks';
import { initialRunnerTarget } from './initial-runner';
import { UNBOUND_ID } from './runner-pool';

let home: string;
let previousHome: string | undefined;

beforeEach(() => {
  home = mkdtempSync(path.join(os.tmpdir(), 'initial-runner-'));
  previousHome = process.env.MOXXY_HOME;
  process.env.MOXXY_HOME = home;
});

afterEach(() => {
  if (previousHome === undefined) delete process.env.MOXXY_HOME;
  else process.env.MOXXY_HOME = previousHome;
  removeDirSync(home);
});

describe('initialRunnerTarget', () => {
  it('starts a fresh install in the Moxxy workspace folder, saved and in front', async () => {
    const desks = new WorkspaceRegistry();

    const target = await initialRunnerTarget(desks);

    expect(target).toEqual({ id: UNBOUND_ID, cwd: path.join(home, 'Moxxy') });
    expect(existsSync(target.cwd)).toBe(true);
    expect((await desks.getActive())?.id).toBe(MOXXY_WORKSPACE_ID);
  });

  it("resumes the active workspace's active session in that workspace's folder", async () => {
    const desks = new WorkspaceRegistry();
    const cwd = path.join(home, 'project');
    mkdirSync(cwd);
    const project = await desks.create({ name: 'Project', cwd });

    expect(await initialRunnerTarget(desks)).toEqual({ id: project.activeSessionId, cwd });
  });
});

it('recovers after the last workspace disappears with a fresh, selectable chat', async () => {
  const desks = new WorkspaceRegistry();
  const project = await desks.create({ name: 'Temporary', cwd:home });
  await desks.remove(project.id);
  const { targetAfterRemoval } = await import('./initial-runner');
  await desks.ensureMoxxyWorkspace();
  const target = await targetAfterRemoval(desks);
  if (!target) throw new Error('missing target');
  expect(target.id).not.toBe(project.activeSessionId);
  expect(target.id).not.toBe(UNBOUND_ID);
  const active = await desks.getActive();
  expect(active).toMatchObject({id:MOXXY_WORKSPACE_ID, activeSessionId:target.id});
  expect(active?.sessions.map(s => s.id)).toEqual([target.id]);
  expect(target.cwd).toBe(path.join(home,'Moxxy'));
  expect(await targetAfterRemoval(desks)).toEqual(target);
});

it('waits for a user choice after removal and opens the default workspace only on request', async () => {
  const desks = new WorkspaceRegistry();
  const project = await desks.create({ name: 'Temporary', cwd:home });
  await desks.remove(project.id);
  const { targetAfterRemoval } = await import('./initial-runner');
  expect(await targetAfterRemoval(desks)).toBeNull();
  expect(await desks.list()).toEqual([]);
});
