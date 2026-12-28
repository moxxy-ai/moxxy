import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { asSkillId, assertDefined, type AppContext, type Skill, type SkillRegistry, type SkillScope } from '@moxxy/sdk';
import { CrossProcessFireLock } from '@moxxy/sdk/server';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSchedulerPlugin, type BuildSchedulerPluginOptions, type SchedulePromptResult } from './index.js';
import { ScheduleStore } from './store.js';

const skills = (scope: SkillScope, enabled = true): SkillRegistry => {
  const skill: Skill = {
    id: asSkillId('standup'),
    path: '/skills/standup.md',
    scope,
    body: 'Write the standup',
    frontmatter: { name: 'standup', description: 'Daily standup', schedule: { cron: '0 9 * * *', enabled } },
  };
  return { list: () => [skill], get: () => skill, byName: () => skill, filterByTriggers: () => [] };
};

describe('whether the schedules need this process', () => {
  let dir: string;
  let store: ScheduleStore;
  let fired: string[];
  let answer: (result: SchedulePromptResult) => void;

  const build = (over: Partial<BuildSchedulerPluginOptions> = {}) =>
    buildSchedulerPlugin({
      store,
      runner: {
        runPrompt: ({ prompt }) => {
          fired.push(prompt);
          return new Promise((resolve) => (answer = resolve));
        },
      },
      inbox: { dir: path.join(dir, 'inbox') },
      fireLock: new CrossProcessFireLock({ dir: path.join(dir, 'locks') }),
      ...over,
    });
  const inUse = ({ plugin }: ReturnType<typeof build>) => {
    const { hooks } = plugin;
    assertDefined(hooks, 'the scheduler has hooks');
    assertDefined(hooks.onIdleCheck, 'the scheduler says whether it is in use');
    return hooks.onIdleCheck({} as AppContext);
  };
  const due = (extra: object = {}) => store.create({ name: 'due', prompt: 'p', runAt: Date.now() - 1000, ...extra });

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'moxxy-schedule-use-'));
    store = new ScheduleStore({ file: path.join(dir, 'schedules.json') });
    fired = [];
  });
  afterEach(() => removeDir(dir));

  it('a running schedule keeps the process, a finished one does not', async () => {
    await due();
    const scheduler = build();
    expect(inUse(scheduler)).toBeUndefined();

    const tick = scheduler.poller.tickOnce();
    await vi.waitFor(() => expect(fired).toHaveLength(1));
    expect(inUse(scheduler)).toBe('a schedule runs');

    answer({ text: 'ok' });
    await tick;
    expect(inUse(scheduler)).toBeUndefined();
  });

  it('a scheduled workflow keeps the process also after the tick that started it', async () => {
    await due({ source: 'workflow', workflowName: 'report' });
    const scheduler = build();
    await scheduler.poller.tickOnce();
    await vi.waitFor(() => expect(fired).toHaveLength(1));
    expect(inUse(scheduler)).toBe('a schedule runs');

    answer({ text: 'ok' });
    await vi.waitFor(() => expect(inUse(scheduler)).toBeUndefined());
  });

  it('a process that ends starts no schedule and leaves it to another one', async () => {
    const ending = new AbortController();
    const scheduler = build({ signal: ending.signal });
    await due();

    ending.abort();
    expect(await scheduler.poller.tickOnce()).toBe(0);
    expect(fired).toEqual([]);

    const tick = build().poller.tickOnce();
    await vi.waitFor(() => expect(fired).toHaveLength(1));
    answer({ text: 'ok' });
    expect(await tick).toBe(1);
  });

  it('a schedule of a skill in this folder needs a process of this folder', () => {
    expect(inUse(build({ skills: skills('project') }))).toBe("a skill of this folder has a schedule");
    expect(inUse(build({ skills: skills('project', false) }))).toBeUndefined();
    expect(inUse(build({ skills: skills('user') }))).toBeUndefined();
  });
});
