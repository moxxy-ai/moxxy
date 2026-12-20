/**
 * The analytics recorder over the REAL prefs and analytics files in a temp
 * `MOXXY_HOME`, sending to a REAL local HTTP receiver that stands in for the
 * telemetry relay (the one external boundary).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { AnalyticsEvent } from '@moxxy/desktop-ipc-contract/telemetry';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import {
  configureAnalytics,
  flushAnalytics,
  recordActivity,
  recordIdle,
  recordMeasurement,
  recordFeatureUsed,
  recordTaskCompleted,
  startAnalytics,
  MAX_QUEUED_EVENTS,
} from './analytics';
import { updatePrefs } from '../prefs';
import { answerPrivacyNotice, updatePrivacy } from './privacy';

interface Receiver {
  readonly url: string;
  readonly batches: AnalyticsEvent[][];
  status: number;
  /** Hold every answer until released. */
  hold: boolean;
  release: () => void;
  close: () => Promise<void>;
}

async function startReceiver(port = 0): Promise<Receiver> {
  const batches: AnalyticsEvent[][] = [];
  const waiting: Array<() => void> = [];
  const server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      const answer = (): void => {
        if (receiver.status < 300) batches.push((JSON.parse(body) as { events: AnalyticsEvent[] }).events);
        res.writeHead(receiver.status, { 'content-type': 'application/json' }).end('{}');
      };
      if (receiver.hold) waiting.push(answer);
      else answer();
    });
  });
  const receiver: Receiver = {
    url: '',
    batches,
    status: 202,
    hold: false,
    release: () => {
      for (const go of waiting.splice(0)) go();
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  (receiver as { url: string }).url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/events`;
  return receiver;
}

let home: string;
let originalHome: string | undefined;
let receiver: Receiver;
let now: Date;

const analyticsFile = (): string => path.join(home, 'desktop', 'analytics.json');
const sent = (): AnalyticsEvent[] => receiver.batches.flat();
const names = (): string[] => sent().map((event) => event.name);

function configure(endpoint: string | null = receiver.url): void {
  configureAnalytics({ endpoint, appVersion: '0.54.1', platform: 'darwin', arch: 'arm64', now: () => now, autoFlush: false });
}

beforeEach(async () => {
  home = mkdtempSync(path.join(os.tmpdir(), 'analytics-'));
  originalHome = process.env.MOXXY_HOME;
  process.env.MOXXY_HOME = home;
  now = new Date('2026-12-17T10:00:00.000Z');
  receiver = await startReceiver();
  configure();
});

afterEach(async () => {
  configureAnalytics(null);
  receiver.release();
  await receiver.close();
  if (originalHome === undefined) delete process.env.MOXXY_HOME;
  else process.env.MOXXY_HOME = originalHome;
  removeDirSync(home);
});

describe('before the person chose', () => {
  it('records and sends nothing', async () => {
    await recordActivity();
    await recordTaskCompleted();
    await recordFeatureUsed('voice');

    expect(await flushAnalytics()).toBe('off');
    expect(receiver.batches).toEqual([]);
    expect(existsSync(analyticsFile())).toBe(false);
  });
});

describe('a choice made in Settings', () => {
  it('answers the analytics notice too, so it is not asked again', async () => {
    expect((await updatePrivacy({ basicAnalytics: true })).noticeAnswered).toBe(true);
    expect((await updatePrivacy({ basicAnalytics: false })).noticeAnswered).toBe(true);
  });
});

describe('with the essential data on', () => {
  it('marks the start of measurement without crediting a day', async () => {
    await updatePrivacy({ basicAnalytics: true });

    expect(await flushAnalytics()).toBe('sent');

    expect(names()).toEqual(['desktop_first_launch']);
    const installId = (JSON.parse(readFileSync(analyticsFile(), 'utf8')) as { installId: string }).installId;
    expect(sent()[0]).toMatchObject({ installId, appVersion: '0.54.1', platform: 'darwin', arch: 'arm64', occurredAt: now.toISOString() });
    expect(Object.keys(sent()[0] ?? {}).sort()).toEqual(['appVersion', 'arch', 'id', 'installId', 'name', 'occurredAt', 'platform', 'version']);
  });

  it('counts one active day per UTC day, however often Moxxy starts', async () => {
    await answerPrivacyNotice({ basicAnalytics: true });
    await recordActivity();
    await recordActivity();
    now = new Date('2026-12-17T23:59:00.000Z');
    await recordActivity();
    now = new Date('2026-12-18T00:01:00.000Z');
    await recordActivity();
    await flushAnalytics();

    expect(names()).toEqual(['desktop_first_launch', 'desktop_active_day', 'desktop_session', 'desktop_session', 'desktop_active_time', 'desktop_active_day', 'desktop_active_time']);
  });

  it('sends one event per completed task', async () => {
    await updatePrivacy({ basicAnalytics: true });
    await recordTaskCompleted();
    await recordTaskCompleted();
    await flushAnalytics();

    expect(names().filter((name) => name === 'desktop_task_completed')).toHaveLength(2);
  });

  it('counts features only with feature usage on', async () => {
    await updatePrivacy({ basicAnalytics: true });
    await recordFeatureUsed('voice');
    await updatePrivacy({ featureUsage: true });
    await recordFeatureUsed('attachment');
    await flushAnalytics();

    expect(sent().filter((event) => event.name === 'desktop_feature_used').map((event) => event.feature)).toEqual(['attachment']);
  });

  it('keeps events through a network outage and sends each once, under the same id, when it is back', async () => {
    const url = receiver.url;
    await receiver.close();
    await updatePrivacy({ basicAnalytics: true });
    await recordTaskCompleted();

    expect(await flushAnalytics()).toBe('failed');
    const queued = (JSON.parse(readFileSync(analyticsFile(), 'utf8')) as { queue: AnalyticsEvent[] }).queue.map((e) => e.id);
    expect(queued).toHaveLength(3);

    receiver = await startReceiver(Number(new URL(url).port));
    expect(await flushAnalytics()).toBe('sent');
    expect(sent().map((event) => event.id)).toEqual(queued);
    expect(await flushAnalytics()).toBe('nothing');
    expect(sent()).toHaveLength(3);
  });

  it('retries a busy relay later rather than dropping the events', async () => {
    await updatePrivacy({ basicAnalytics: true });
    receiver.status = 429;
    expect(await flushAnalytics()).toBe('failed');
    receiver.status = 202;
    expect(await flushAnalytics()).toBe('sent');
    expect(names()).toEqual(['desktop_first_launch']);
  });

  it('drops a batch the relay refuses as invalid, so it cannot block the queue', async () => {
    await updatePrivacy({ basicAnalytics: true });
    receiver.status = 400;
    expect(await flushAnalytics()).toBe('failed');
    receiver.status = 202;
    expect(await flushAnalytics()).toBe('nothing');
  });

  it('keeps the queue bounded and forgets events older than a week', async () => {
    await updatePrivacy({ basicAnalytics: true });
    for (let i = 0; i < MAX_QUEUED_EVENTS + 5; i += 1) await recordTaskCompleted();
    const queue = (): AnalyticsEvent[] => (JSON.parse(readFileSync(analyticsFile(), 'utf8')) as { queue: AnalyticsEvent[] }).queue;
    expect(queue()).toHaveLength(MAX_QUEUED_EVENTS);

    // Eight days later: only that day's active day and its task are left.
    now = new Date('2026-12-25T10:00:01.000Z');
    await recordTaskCompleted();
    expect(queue().map((event) => [event.name, event.occurredAt])).toEqual([
      ['desktop_task_completed', now.toISOString()],
    ]);
  });
});

describe('turning the essential data off', () => {
  it('sends nothing that was still waiting', async () => {
    await updatePrivacy({ basicAnalytics: true });
    await recordTaskCompleted();
    await updatePrivacy({ basicAnalytics: false });

    expect(await flushAnalytics()).toBe('off');
    expect(receiver.batches).toEqual([]);
    expect(existsSync(analyticsFile())).toBe(false);
  });

  it('cancels a send in flight and does not bring the data back', async () => {
    await updatePrivacy({ basicAnalytics: true });
    receiver.hold = true;
    const sending = flushAnalytics();
    await waitFor(() => receiver.hold && existsSync(analyticsFile()));
    await new Promise((resolve) => setTimeout(resolve, 30));

    await updatePrivacy({ basicAnalytics: false });
    receiver.release();

    expect(await sending).toBe('off');
    expect(existsSync(analyticsFile())).toBe(false);
  });
});

describe('without a relay configured', () => {
  it('queues nothing', async () => {
    configure(null);
    await updatePrivacy({ basicAnalytics: true });
    await recordTaskCompleted();

    expect(await flushAnalytics()).toBe('nothing');
    const state = JSON.parse(readFileSync(analyticsFile(), 'utf8')) as { queue?: unknown[] };
    expect(state.queue ?? []).toEqual([]);
  });
});

async function waitFor(check: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !check(); i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
}

describe('at app launch', () => {
  it('counts a launch without activity and sends it, with no other call', async () => {
    now = new Date('2026-12-16T10:00:00.000Z');
    await updatePrivacy({ basicAnalytics: true });
    expect(await flushAnalytics()).toBe('sent');

    startAnalytics({ endpoint: receiver.url, appVersion: '0.54.2', platform: 'darwin', arch: 'arm64' });

    await vi.waitFor(() => expect(names()).toEqual(['desktop_first_launch', 'desktop_launch']));
    expect(sent()[1]).toMatchObject({ appVersion: '0.54.2' });
  });

  it('sends nothing when the person has not turned analytics on', async () => {
    startAnalytics({ endpoint: receiver.url, appVersion: '0.54.2', platform: 'darwin', arch: 'arm64' });

    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(receiver.batches).toEqual([]);
    expect(existsSync(analyticsFile())).toBe(false);
  });
});

it('removes queued feature usage on opt-out even if re-enabled before the next retry', async () => {
  await updatePrivacy({ basicAnalytics: true, featureUsage: true });
  await recordFeatureUsed('voice');
  await recordTaskCompleted();
  await updatePrivacy({ featureUsage: false });
  await updatePrivacy({ featureUsage: true });
  await recordFeatureUsed('attachment');
  expect(await flushAnalytics()).toBe('sent');
  expect(sent().map((event) => event.feature ?? event.name)).toEqual([
    'desktop_first_launch', 'desktop_task_completed', 'desktop_activation', 'attachment',
  ]);
});

it('checks the current optional choice again before sending an older queue', async () => {
  await updatePrivacy({ basicAnalytics: true, featureUsage: true });
  await recordFeatureUsed('workflow_run');
  await updatePrefs({ analyticsFeatures: false });
  expect(await flushAnalytics()).toBe('sent');
  expect(sent().map((event) => event.name)).toEqual(['desktop_first_launch']);
});

it('drops unapproved fields and events from a different period before the queue leaves the computer', async () => {
  await updatePrivacy({ basicAnalytics: true });
  await recordActivity();
  const state = JSON.parse(readFileSync(analyticsFile(), 'utf8'));
  const [first, day] = state.queue;
  state.queue = [{ ...first, prompt: 'private' }, { ...first, installId: first.id }, day];
  writeFileSync(analyticsFile(), JSON.stringify(state));
  expect(await flushAnalytics()).toBe('sent');
  expect(sent()).toEqual([day]);
});

it('keeps one cancellable delivery when the startup flush overlaps the next flush', async () => {
  await updatePrivacy({ basicAnalytics: true, featureUsage: true });
  await recordFeatureUsed('voice');
  await Promise.all([flushAnalytics(), flushAnalytics()]);
  expect(receiver.batches).toHaveLength(1);
  expect(names()).toEqual(['desktop_first_launch', 'desktop_feature_used']);
});

it('only starts sessions for interactions and caps idle time at one minute', async () => {
  await updatePrivacy({ basicAnalytics: true });
  await recordMeasurement({ name: 'desktop_view', data: { view: 'settings' } });
  await recordActivity();
  now = new Date(now.getTime() + 120000);
  await recordIdle();
  await recordActivity();
  now = new Date(now.getTime() + 100);
  await recordIdle();
  now = new Date(now.getTime() + 1800000);
  await recordActivity();
  await recordTaskCompleted();
  await recordTaskCompleted();
  await flushAnalytics();
  expect(names().filter(n => n === 'desktop_session')).toHaveLength(2);
  expect(names()).not.toContain('desktop_view');
  expect(sent().filter(e => e.name === 'desktop_active_time').map(e => e.data)).toEqual([{durationMs:60000},{durationMs:100}]);
  expect(names().filter(n => n === 'desktop_activation')).toHaveLength(1);
});

it('forgets optional measurements on revocation without losing basic outcomes', async () => {
  await updatePrivacy({basicAnalytics:true, featureUsage:true});
  await recordMeasurement({ name:'desktop_view', data:{view:'analytics'} });
  await recordMeasurement({ name:'desktop_task', data:{outcome:'cancelled'} });
  await updatePrivacy({featureUsage:false});
  await updatePrivacy({featureUsage:true});
  await flushAnalytics();
  expect(names()).toEqual(['desktop_first_launch','desktop_task']);
});

it('tracks only approved tools once per turn, excludes provider calls and preserves no identifiers', async () => {
  await updatePrivacy({basicAnalytics:true, featureUsage:true});
  const { trackTurn } = await import('./turn');
  const turn = trackTurn('turn', {activeProvider:'private',defaultModel:'private'});
  for (const [i, name] of ['Bash','terminal','computer_click','browser_navigate','browser_private','mcp_private','terminal'].entries()) {
    const callId = 'private-' + i;
    const event = {turnId:'turn',callId};
    turn.event({ ...event, type:'tool_call_requested', name, ...(i===6 ? {executedBy:'provider'} : {}) });
    turn.event({ ...event, type:'tool_call_approved' });
    turn.event({ ...event, turnId:'other',type:'tool_call_denied' });
    if (i===1) turn.event({...event,type:'tool_call_denied'});
    turn.event({ ...event, type:'tool_result',ok:i!==2,error:i===2 ? {kind:'timeout'} : undefined });
    turn.event({ ...event, type:'tool_result',ok:true });
  }
  turn.finish('success');
  await recordMeasurement({name:'desktop_launch',data:{}});
  await flushAnalytics();
  expect(sent().filter(e=>e.name==='desktop_tool').map(e=>e.data)).toEqual([
    expect.objectContaining({tool:'bash',outcome:'success'}),
    expect.objectContaining({tool:'terminal',outcome:'denied'}),
    expect.objectContaining({tool:'computer',outcome:'timeout'}),
    expect.objectContaining({tool:'browser',operation:'navigate',outcome:'success'}),
  ]);
  expect(sent().find(e=>e.name==='desktop_model')?.data).toMatchObject({model:'custom',provider:'custom'});
  expect(JSON.stringify(sent())).not.toContain('private');
});

it('counts navigation but never credits background events with an active day', async () => {
  await updatePrivacy({basicAnalytics:true,featureUsage:true});
  const { observe, instrument } = await import('./observe');
  await observe({kind:'view',view:'workflows'});
  await instrument('workflows.run', {}, async () => ({status:'failed'}));
  await recordMeasurement({name:'desktop_launch',data:{}});
  await flushAnalytics();
  expect(names()).not.toContain('desktop_active_day');
  expect(sent().filter(e=>e.name==='desktop_action').map(e=>e.data)).toContainEqual(
    expect.objectContaining({action:'workflow_run',outcome:'failure'}));
  expect(names()).toContain('desktop_view');
});

it('records outcomes for memory and setup and marks an available update separately', async () => {
  await updatePrivacy({basicAnalytics:true,featureUsage:true});
  const { trackTurn } = await import('./turn');
  const { instrument } = await import('./observe');
  const turn = trackTurn('turn', {activeProvider:'openai',defaultModel:'gpt-5.5'});
  for (const name of ['enable_plugin','memory_save']) {
    turn.event({type:'tool_call_requested',turnId:'turn',callId:name,name,input:{packageName:'@moxxy/plugin-memory',body:'private'}});
    turn.event({type:'tool_result',turnId:'turn',callId:name,ok:true});
  }
  turn.finish('success');
  await instrument('onboarding.provisionProvider',{model:'private'},async () => undefined);
  await instrument('app.checkUpdate', {},async () => ({available:true}));
  await recordMeasurement({name:'desktop_launch',data:{}});
  await flushAnalytics();
  for (const action of ['memory_enable','memory_use','update_available']) {
    expect(sent().map(e => e.data)).toContainEqual(expect.objectContaining({action,outcome:'success'}));
  }
  expect(sent().map(e => e.data)).toContainEqual({step:'model'});
  expect(JSON.stringify(sent())).not.toContain('private');
});

it('does not credit turns begun before consent or in a revoked period', async () => {
  const { trackTurn } = await import('./turn');
  const first = trackTurn('1', {activeProvider:'openai'});
  await updatePrivacy({ basicAnalytics:true,featureUsage:true });
  const second = trackTurn('2', {activeProvider:'openai'});
  await updatePrivacy({basicAnalytics:false});
  await updatePrivacy({ basicAnalytics:true,featureUsage:true });
  first.finish('success');
  second.finish('success');
  await flushAnalytics();
  expect(names()).toEqual(['desktop_first_launch']);
});

it('never saves a measurement outside the contract, even locally', async () => {
  await updatePrivacy({basicAnalytics:true,featureUsage:true});
  const data = {view:'settings' as const, privateText:'not allowed'};
  await recordMeasurement({name:'desktop_view',data});
  expect(readFileSync(analyticsFile(),'utf8')).not.toContain('not allowed');
});

it('separates failed checks, empty dictation and cancelled workflows from successes', async () => {
  await updatePrivacy({basicAnalytics:true,featureUsage:true});
  const { instrument } = await import('./observe');
  await instrument('app.checkUpdate',undefined,async () => ({available:false,error:'private'}));
  await instrument('session.transcribe',{},async () => '');
  await instrument('workflows.run',{},async () => ({status:'cancelled'}));
  await recordMeasurement({name:'desktop_launch',data:{}});
  await flushAnalytics();
  expect(sent().map(e => e.data)).toEqual(expect.arrayContaining([
    expect.objectContaining({action:'update_check',outcome:'failure'}),
    expect.objectContaining({action:'dictate',outcome:'unknown'}),
    expect.objectContaining({action:'workflow_run',outcome:'cancelled'}),
  ]));
  expect(JSON.stringify(sent())).not.toContain('private');
});

it('keeps the original feature counters in the same grant as their operations', async () => {
  const { instrument } = await import('./observe');
  const { trackTurn } = await import('./turn');
  await updatePrivacy({ basicAnalytics:true });
  await instrument('session.transcribe', {}, async () => {
    await updatePrivacy({ featureUsage:true });
    return 'sample';
  });
  const turn = trackTurn('turn', {activeProvider:'custom'});
  await instrument('workflows.run', {}, async () => {
    await updatePrivacy({featureUsage:false});
    await updatePrivacy({featureUsage:true});
    return { status:'completed' };
  });
  turn.attachments([{kind:'file',content:'private'}]);
  await instrument('voice.live.start', {}, async () => 'ok');
  await instrument('workflows.run', {}, async () => ({status:'completed'}));
  await recordMeasurement({name:'desktop_launch',data:{}});
  await flushAnalytics();
  expect(sent().filter(event => event.feature).map(event => event.feature)).toEqual(['voice','workflow_run']);
  expect(names()).not.toContain('desktop_attachment');
});

it('reports the requested model, separating the harness, connection and declared login type', async () => {
  await updatePrivacy({ basicAnalytics: true, featureUsage: true });
  const { trackTurn } = await import('./turn');
  const cases = [
    ['openai', 'gpt-4.1', 'api-key', 'moxxy', 'api', null],
    ['anthropic', 'claude-haiku-5-5', 'api-key', 'moxxy', 'api', 'high'],
    ['claude-code', 'claude-haiku-5-5', 'oauth', 'external_agent', 'agent_sdk', 'medium'],
    ['codex-agent', 'gpt-6.1-terra', 'oauth', 'external_agent', 'app_server', 'high'],
    ['opencode', 'private', 'oauth', 'external_agent', 'acp', 'default'],
    ['antigravity', 'private', 'oauth', 'external_agent', 'acp', 'low'],
  ] as const;
  for (const [name, model, authKind, harness, , effort] of cases) {
    const turn = trackTurn('turn', {
      activeProvider: name, defaultModel: 'private', reasoningEffort: effort,
      providers: [{ name, authKind, models: [], supportsLiveModelDiscovery: false,
        ...(harness === 'external_agent' ? { agentName: 'private agent' } : {}) }],
    });
    turn.event({ type: 'provider_request', turnId: 'other', provider: 'private', model: 'private' });
    turn.event({ type: 'provider_request', turnId: 'turn', provider: name, model, harness,
      ...(harness === 'moxxy' ? { requestAuthKind: authKind } : {}) });
    turn.finish('success');
  }
  trackTurn('failed', { activeProvider: 'openai' }).finish('failure');
  await recordMeasurement({ name: 'desktop_launch', data: {} });
  await flushAnalytics();
  const rows = sent().filter(e => e.name === 'desktop_model').map(e => e.data);
  expect(rows).toHaveLength(cases.length + 1);
  cases.forEach(([provider, model, authKind, harness, connection, effort], i) => {
    expect(rows[i]).toMatchObject({ provider, model: model === 'private' ? 'custom' : model,
      authKind: harness === 'external_agent' ? 'agent-managed' : authKind, harness, connection, effort: effort ?? 'off' });
  });
  expect(rows.at(-1)).toMatchObject({ harness: 'unknown', connection: 'unknown', authKind: 'unknown', effort: 'unknown' });
  expect(JSON.stringify(sent())).not.toContain('private');
});

it('uses the live runtime over the plugin default and keeps unknown models anonymous', async () => {
  await updatePrivacy({ basicAnalytics: true, featureUsage: true });
  const { trackTurn } = await import('./turn');
  for (const [provider, model] of [['anthropic', 'claude-sonnet-5-5'], ['openai', 'gpt-5.6-luna'], ['google', 'gemini-2.5-flash'], ['xai', 'grok-4'], ['private', 'private']] as const) {
    const turn = trackTurn('turn', {
      activeProvider: provider, reasoningEffort: 'high',
      providers: [{ name: provider, authKind: 'api-key', models: [], supportsLiveModelDiscovery: false }],
    });
    turn.event({ type: 'provider_request', turnId: 'turn', provider, model, harness: 'moxxy',
      requestAuthKind: provider === 'anthropic' ? 'oauth' : 'api-key' });
    turn.finish('success');
  }
  await recordMeasurement({ name: 'desktop_launch', data: {} });
  await flushAnalytics();
  expect(sent().filter(e => e.name === 'desktop_model').map(e => e.data)).toMatchObject([
    { provider: 'anthropic', model: 'claude-sonnet-5-5', authKind: 'oauth', connection: 'api', harness: 'moxxy' },
    { provider: 'openai', model: 'gpt-5.6-luna', family: 'gpt' },
    { provider: 'google', model: 'gemini-2.5-flash', family: 'gemini' },
    { provider: 'xai', model: 'grok-4', family: 'grok' },
    { provider: 'custom', model: 'custom', authKind: 'unknown' },
  ]);
  expect(JSON.stringify(sent())).not.toContain('private');
});

it('does not assume the credential a separate agent used or infer OAuth from its login screen', async () => {
  await updatePrivacy({ basicAnalytics: true, featureUsage: true });
  const { trackTurn } = await import('./turn');
  const turn = trackTurn('turn', {activeProvider: 'claude-code', providers: [
    { name: 'claude-code', authKind: 'oauth', models: [], agentName: 'Claude', supportsLiveModelDiscovery: false },
  ]});
  turn.event({ type: 'provider_request', turnId: 'turn', provider: 'claude-code', model: 'claude-haiku-5-5' });
  turn.finish('success');
  await recordMeasurement({ name: 'desktop_launch', data: {} });
  await flushAnalytics();
  expect(sent().find(e => e.name === 'desktop_model')?.data).toMatchObject({ authKind: 'agent-managed' });
});

describe('many tool calls in one task', () => {
  it('adds up repeated operations into one event per kind, sent when the turn ends', async () => {
    await updatePrivacy({ basicAnalytics: true, featureUsage: true });
    const { trackTurn } = await import('./turn');
    const turn = trackTurn('turn', { activeProvider: 'openai' });
    const call = (callId: string, name: string, ok: boolean): void => {
      turn.event({ type: 'tool_call_requested', turnId: 'turn', callId, name });
      turn.event({ type: 'tool_result', turnId: 'turn', callId, ok, ...(ok ? {} : { error: { kind: 'threw' } }) });
    };
    for (let i = 0; i < 120; i += 1) call(`scroll-${i}`, 'browser_scroll', true);
    call('scroll-failed', 'browser_scroll', false);
    call('open-1', 'browser_navigate', true);
    call('open-2', 'browser_navigate', true);
    await flushAnalytics();
    expect(names()).not.toContain('desktop_tool');

    turn.finish('success');
    await recordMeasurement({ name: 'desktop_launch', data: {} });
    await flushAnalytics();
    const tools = sent().filter((e) => e.name === 'desktop_tool').map((e) => e.data);
    expect(tools).toEqual([
      expect.objectContaining({ tool: 'browser', operation: 'scroll', outcome: 'success', count: 120 }),
      expect.objectContaining({ tool: 'browser', operation: 'scroll', outcome: 'failure', count: 1 }),
      expect.objectContaining({ tool: 'browser', operation: 'navigate', outcome: 'success', count: 2 }),
    ]);
  });

  it('counts a Computer Use step the permissions blocked as denied, not as a failure', async () => {
    await updatePrivacy({ basicAnalytics: true, featureUsage: true });
    const { trackTurn } = await import('./turn');
    const turn = trackTurn('turn', { activeProvider: 'openai' });
    for (const [callId, code] of [['a', 'app_not_allowed'], ['b', 'permissions_not_granted'], ['c', 'hit_test_mismatch']] as const) {
      turn.event({ type: 'tool_call_requested', turnId: 'turn', callId, name: 'computer_click' });
      turn.event({ type: 'tool_result', turnId: 'turn', callId, ok: false, error: { kind: 'threw', code, message: 'private' } });
    }
    turn.finish('success');
    await recordMeasurement({ name: 'desktop_launch', data: {} });
    await flushAnalytics();
    expect(sent().filter((e) => e.name === 'desktop_tool').map((e) => e.data)).toEqual([
      expect.objectContaining({ tool: 'computer', outcome: 'denied', count: 2 }),
      expect.objectContaining({ tool: 'computer', outcome: 'failure', count: 1 }),
    ]);
    expect(JSON.stringify(sent())).not.toContain('private');
  });
});

describe('a full queue', () => {
  it('gives up optional measurements before the start of measurement and other essential events', async () => {
    await updatePrivacy({ basicAnalytics: true, featureUsage: true });
    for (let i = 0; i < MAX_QUEUED_EVENTS + 100; i += 1) {
      await recordMeasurement({ name: 'desktop_view', data: { view: 'chat' } });
    }
    await recordTaskCompleted();
    const queue = (JSON.parse(readFileSync(analyticsFile(), 'utf8')) as { queue: AnalyticsEvent[] }).queue;
    expect(queue).toHaveLength(MAX_QUEUED_EVENTS);
    expect(queue.map((event) => event.name)).toEqual(expect.arrayContaining([
      'desktop_first_launch', 'desktop_task_completed', 'desktop_activation',
    ]));
  });
});

describe('setting up Moxxy', () => {
  it('records the runtime and CLI preparation of this launch once the person agrees, never before', async () => {
    const { recordSetupResult } = await import('./analytics');
    await recordSetupResult('node', 'success', 1234);
    await recordSetupResult('cli', 'failure', 99);
    expect(existsSync(analyticsFile())).toBe(false);

    await updatePrivacy({ basicAnalytics: true });
    await flushAnalytics();
    expect(sent().filter((e) => e.name === 'desktop_setup').map((e) => e.data)).toEqual([
      { step: 'node', outcome: 'success', durationMs: 1234 },
      { step: 'cli', outcome: 'failure', durationMs: 99 },
    ]);
  });

  it('forgets the preparation result when the person declines', async () => {
    const { recordSetupResult } = await import('./analytics');
    await recordSetupResult('node', 'success', 10);
    await updatePrivacy({ basicAnalytics: false });
    await updatePrivacy({ basicAnalytics: true });
    await flushAnalytics();
    expect(names()).not.toContain('desktop_setup');
  });

  it('counts a connected provider once although its key is saved first', async () => {
    await updatePrivacy({ basicAnalytics: true, featureUsage: true });
    const { instrument } = await import('./observe');
    await instrument('onboarding.saveProviderKey', { provider: 'openai', secret: 'private' }, async () => undefined);
    await instrument('onboarding.provisionProvider', { provider: 'openai' }, async () => undefined);
    await flushAnalytics();
    expect(sent().filter((e) => e.name === 'desktop_setup').map((e) => e.data)).toEqual([{ step: 'provider' }]);
    expect(JSON.stringify(sent())).not.toContain('private');
  });

  it('records a runtime installed from the setup screen, with its result', async () => {
    await updatePrivacy({ basicAnalytics: true });
    const { instrument } = await import('./observe');
    await instrument('onboarding.installNode', undefined, async () => ({ ok: false, version: null }));
    await instrument('onboarding.installMoxxyCli', undefined, async () => 0);
    await flushAnalytics();
    expect(sent().filter((e) => e.name === 'desktop_setup').map((e) => e.data)).toEqual([
      expect.objectContaining({ step: 'node', outcome: 'failure' }),
      expect.objectContaining({ step: 'cli', outcome: 'success' }),
    ]);
  });
});
