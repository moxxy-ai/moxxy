import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Session, silentLogger } from '@moxxy/core';
import { ScheduleStore } from '@moxxy/plugin-scheduler';
import { defineMode, definePlugin, defineProvider } from '@moxxy/sdk';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkflowRunner } from './build-workflow-runner.js';
import { buildWorkflowsIntegration, type WorkflowsIntegration } from './workflows.js';

const yaml = (name: string, on: ReadonlyArray<string> = [], description = 'test workflow'): string =>
  [
    `name: ${name}`,
    `description: ${description}`,
    ...(on.length > 0 ? ['on:', ...on.map((line) => `  ${line}`)] : []),
    'delivery:',
    '  inbox: false',
    'steps:',
    '  - id: s1',
    '    prompt: hi',
    '',
  ].join('\n');

const models = [{ id: 'm', contextWindow: 1_000, supportsTools: false, supportsStreaming: true }];
/** An agent that answers every prompt with a question. */
const asks = definePlugin({
  name: 'agent-that-asks',
  providers: [
    defineProvider({
      name: 'agent',
      models,
      createClient: () => ({ name: 'agent', models, stream: async function* () {}, countTokens: async () => 0 }),
    }),
  ],
  modes: [
    defineMode({
      name: 'default',
      run: async function* ({ emit, sessionId, turnId }) {
        await emit({ type: 'assistant_message', sessionId, turnId, source: 'model', content: 'Which colour?', stopReason: 'end_turn' });
      },
    }),
  ],
});

describe('whether the workflows need this process', () => {
  let dir: string;
  let folder: string;
  let runs: string[];
  let finish: () => void;
  let integration: WorkflowsIntegration | undefined;

  const save = async (where: 'user' | 'project', name: string, text: string) => {
    const target = where === 'user' ? path.join(dir, 'home', 'workflows') : path.join(folder, '.moxxy', 'workflows');
    await mkdir(target, { recursive: true });
    await writeFile(path.join(target, `${name}.yaml`), text);
  };
  const boot = async (): Promise<Session> => {
    const session = new Session({ cwd: folder, logger: silentLogger });
    session.workflowExecutors.register({
      name: 'stub',
      run: async (workflow) => {
        runs.push(`${workflow.name}: ${workflow.description}`);
        await new Promise<void>((resolve) => (finish = resolve));
        return { ok: true, status: 'completed', steps: [], output: '' };
      },
    });
    integration = buildWorkflowsIntegration({
      session,
      scheduleStore: new ScheduleStore({ file: path.join(dir, 'schedules.json') }),
      ownerSessionId: 'this-chat',
    });
    session.pluginHost.registerStatic(integration.plugin);
    await session.dispatcher.dispatchInit(session.appContext());
    return session;
  };
  const start = (session: Session, name: string) => {
    const runner = session.services.require<WorkflowRunner>('workflowRunner');
    return runner.runNow({ name, trigger: 'test' });
  };

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'moxxy-workflow-use-'));
    folder = path.join(dir, 'folder');
    await mkdir(folder, { recursive: true });
    vi.stubEnv('MOXXY_HOME', path.join(dir, 'home'));
    runs = [];
    integration = undefined;
  });
  afterEach(async () => {
    integration?.stop();
    vi.unstubAllEnvs();
    await removeDir(dir);
  });

  it('a running workflow keeps the process, a finished one does not', async () => {
    await save('user', 'report', yaml('report'));
    const session = await boot();
    expect(session.inUse()).toEqual([]);

    const run = start(session, 'report');
    expect(session.inUse()).toEqual(['@moxxy/plugin-workflows: a workflow runs']);
    await vi.waitFor(() => expect(runs).toHaveLength(1));

    finish();
    await run;
    expect(session.inUse()).toEqual([]);
  });

  it('a workflow that asked the person keeps the process its answer goes to', async () => {
    await save('user', 'paint', `${yaml('paint')}    awaitInput: true\n`);
    const session = await boot();
    session.pluginHost.registerStatic(asks);
    session.providers.setActive('agent');
    session.workflowExecutors.setActive('dag');

    const { status, runId } = await start(session, 'paint');
    expect(status).toBe('paused');
    expect(session.inUse()).toEqual(['a sub-agent waits to go on']);

    const answered = session.services.require<WorkflowRunner>('workflowRunner').resumeNow(String(runId), 'blue');
    expect(session.inUse()).not.toEqual([]);
    await expect(answered).resolves.toMatchObject({ status: 'completed' });
    expect(session.inUse()).toEqual([]);
  });

  it('a workflow that waits for a file to change needs the process that watches', async () => {
    await save('user', 'on-touch', yaml('on-touch', [`fileChanged: ${folder.replace(/\\/g, '/')}/*.txt`]));
    const session = await boot();
    expect(session.inUse()).toEqual(['@moxxy/plugin-workflows: a workflow waits for a file to change']);
  });

  it('a schedule of a workflow in this folder needs a process of this folder, one every process knows does not', async () => {
    const daily = ['schedule:', '  cron: "0 9 * * *"'];
    await save('user', 'everywhere', yaml('everywhere', daily));
    expect((await boot()).inUse()).toEqual([]);

    await save('project', 'here', yaml('here', daily));
    expect((await boot()).inUse()).toEqual(['@moxxy/plugin-workflows: a workflow of this folder has a schedule']);
  });

  it('runs a workflow as another chat saved it in the meantime', async () => {
    await save('user', 'known', yaml('known', [], 'before'));
    const session = await boot();
    await save('user', 'known', yaml('known', [], 'after'));
    await save('user', 'new', yaml('new'));

    for (const name of ['known', 'new']) {
      const run = start(session, name);
      await vi.waitFor(() => expect(runs.at(-1)).toContain(`${name}:`));
      finish();
      await expect(run).resolves.toMatchObject({ ok: true });
    }
    expect(runs).toEqual(['known: after', 'new: test workflow']);
  });
});
