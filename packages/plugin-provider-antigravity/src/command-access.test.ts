/**
 * The commands agy leaves running: what they print and how one of them is
 * stopped. The program is a stand-in (fake-agy.testkit.ts), its commands are
 * real processes and its files lie where agy keeps them.
 */
import { AgentSessionPool } from '@moxxy/agent-connection-kit';
import { AcpAgentProvider, type LeftCommand } from '@moxxy/plugin-provider-acp';
import type { AgentStepEvent, AgentStepRequest, AgentTurnStart } from '@moxxy/sdk';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, win32 } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { commandAccess, endingOnWindows, findProcess, findLog, listOfProcesses, windowsProcesses, type CommandProcess } from './command-access.js';
import { startAgent } from './connection.js';
import { installFakeAgy, type FakeAgy } from './fake-agy.testkit.js';
import { agent } from './index.js';

let agy: FakeAgy | undefined;
const sessions = new AgentSessionPool<never>({ limit: 4 });
afterEach(async () => {
  await sessions.endAll();
  agy?.remove();
});

const node = (script: string, name: string) => `"${process.execPath}" -e "${script}" ${name}`;
const DEV = node(`console.log('ready'); setInterval(() => {}, 1000)`, 'dev-server');
const WATCH = node(`console.log('watching'); setInterval(() => {}, 1000)`, 'watcher');
const DEAF = node(`process.on('SIGTERM', () => {}); console.log('deaf'); setInterval(() => {}, 1000)`, 'deaf');

/** A message to an agy that starts these commands and leaves them running. */
async function started(...starts: string[]) {
  agy = installFakeAgy({ starts });
  const provider = new AcpAgentProvider({ agent, startAgent, models: ['gemini-pro'], sessions });
  const reported: AgentStepEvent[] = [];
  const turns: AgentTurnStart[] = [];
  provider.onAgentActivity(({ events }) => void reported.push(...events));
  provider.onAgentTurn((start) => void turns.push(start));
  const turn = async (more: Partial<AgentStepRequest> = {}) => {
    const events: AgentStepEvent[] = [];
    const req = {
      sessionId: 'conv', turnId: 'turn', cwd: tmpdir(), model: 'gemini-pro', mode: 'default', prompt: [{ type: 'text', text: 'start them' }],
      tools: [], autoApprove: true, signal: new AbortController().signal, earlierConversation: () => undefined, host: {}, ...more,
    } as unknown as AgentStepRequest;
    for await (const event of provider.agentStep(req)) events.push(event);
    return events;
  };
  const events = await turn();
  return {
    provider, turns, turn, events,
    work: () => reported.findLast((event) => event.type === 'background_work')?.work ?? [],
    ends: () => reported.filter((event) => event.type === 'background_work_ended'),
    output: (id: string) => provider.readBackgroundOutput('conv', id),
    stop: (id: string) => provider.stopBackgroundWork('conv', id),
  };
}

describe.skipIf(process.platform === 'win32')('a command agy leaves running', () => {
  it('is listed, shows what it prints, and can be stopped alone', async () => {
    const { events, work, ends, output, stop } = await started(DEV, WATCH);
    expect(events.filter((event) => event.type === 'tool_result')).toEqual([expect.objectContaining({ callId: 'call_1', ok: true }), expect.objectContaining({ callId: 'call_2', ok: true })]);
    expect(work()).toEqual([{ id: 'call_1', kind: 'command', label: DEV }, { id: 'call_2', kind: 'command', label: WATCH }]);
    await vi.waitFor(async () => expect([await output('call_1'), await output('call_2')]).toEqual(['ready\n', 'watching\n']), { timeout: 5000 });

    expect(await stop('call_1')).toBe(true);

    await vi.waitFor(() => expect(ends()).toEqual([expect.objectContaining({ id: 'call_1', status: 'stopped', output: 'ready\n' })]), { timeout: 5000 });
    expect(work()).toEqual([{ id: 'call_2', kind: 'command', label: WATCH }]);
    expect(await output('call_1')).toBeNull();
    expect(await output('call_2')).toBe('watching\n');
  });

  it('is ended for good when it does not listen', async () => {
    const { ends, output, stop } = await started(DEAF);
    await vi.waitFor(async () => expect(await output('call_1')).toBe('deaf\n'), { timeout: 5000 });

    expect(await stop('call_1')).toBe(true);

    await vi.waitFor(() => expect(ends()).toEqual([expect.objectContaining({ id: 'call_1', status: 'stopped' })]), { timeout: 5000 });
  });

  it('is stopped, not the same one in another folder', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'moxxy-two-servers-'));
    for (const name of ['api', 'web']) mkdirSync(join(folder, name));
    const inFolder = (name: string) => `cd ${join(folder, name)} && ${node(`console.log(require('node:path').basename(process.cwd())); setInterval(() => {}, 1000)`, 'dev-server')}`;
    const { ends, output, stop } = await started(inFolder('api'), inFolder('web'));
    await vi.waitFor(async () => expect([await output('call_1'), await output('call_2')]).toEqual(['api\n', 'web\n']), { timeout: 5000 });

    expect(await stop('call_2')).toBe(true);

    await vi.waitFor(() => expect(ends()).toEqual([expect.objectContaining({ id: 'call_2', status: 'stopped', output: 'web\n' })]), { timeout: 5000 });
    removeDirSync(folder);
  });

  it('shows what it prints itself, not the same command started with it', async () => {
    const own = node(`console.log(process.pid); setInterval(() => {}, 1000)`, 'twin');
    const { output } = await started(own, own);
    await vi.waitFor(async () => expect([await output('call_1'), await output('call_2')]).toEqual([expect.stringMatching(/^\d+\n$/), expect.stringMatching(/^\d+\n$/)]), { timeout: 5000 });

    expect(await output('call_1')).not.toBe(await output('call_2'));
  });

  it('is left alone when it cannot be told from another one', async () => {
    const { work, output, stop } = await started(DEV, DEV);
    await vi.waitFor(async () => expect(await output('call_2')).toBe('ready\n'), { timeout: 5000 });

    expect(await stop('call_1')).toBe(false);

    expect(work()).toHaveLength(2);
  });

  it('is stopped once the same one started with it has ended', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'moxxy-one-port-'));
    const server = node(`try { require('node:fs').mkdirSync('${join(folder, 'taken')}'); setInterval(() => {}, 1000); } catch { process.exit(3); }`, 'dev-server');
    const { work, ends, stop } = await started(server, server);
    await vi.waitFor(() => expect(ends()).toEqual([expect.objectContaining({ status: 'failed' })]), { timeout: 5000 });
    const left = work();
    expect(left).toHaveLength(1);

    expect(await stop(left[0]?.id ?? '')).toBe(true);

    await vi.waitFor(() => expect(ends().at(-1)).toMatchObject({ id: left[0]?.id, status: 'stopped' }), { timeout: 5000 });
    removeDirSync(folder);
  });

  it('says how it ended, and agy says a word about it in a turn of its own', async () => {
    const { turn, turns, ends } = await started(node(`console.log('port taken'); process.exit(3)`, 'short'));
    await vi.waitFor(() => expect(turns).toHaveLength(1), { timeout: 5000 });

    expect(ends()).toEqual([expect.objectContaining({ id: 'call_1', status: 'failed', output: 'port taken\n' })]);
    expect(await turn({ continuesAgentTurn: true })).toContainEqual({ type: 'message', text: 'It ended.', stopReason: 'end_turn' });
  });
});

describe('the process of a command', () => {
  const at = 1_000_000;
  const command = (line: string, folder = '/work'): LeftCommand => ({ session: 's', command: line, folder, since: at, until: at + 4_000, ended: false });
  const running = (pid: number, args: string, startedAt = at + 500): CommandProcess => ({ pid, args, startedAt });
  const folders: Record<number, string> = {};
  /** The process of the first command, with the others running beside it. */
  const find = async (processes: ReadonlyArray<CommandProcess>, wanted: string | LeftCommand, ...others: ReadonlyArray<string | LeftCommand>) => {
    const [first, ...beside] = [wanted, ...others].map((one) => (typeof one === 'string' ? command(one) : one));
    return (await findProcess(processes, first as LeftCommand, beside, async (pid) => folders[pid]))?.pid;
  };

  it('is known by what it runs, also once the shell gave way to it', async () => {
    const processes = [running(7, 'node -e setInterval(()=>{},1000) web'), running(8, 'node -e setInterval(()=>{},1000) api'), running(9, 'zsh -c npm run build | tee build.log')];
    expect(await find(processes, `node -e "setInterval(()=>{},1000)" web`)).toBe(7);
    expect(await find(processes, `cd app && PORT=7001 node -e "setInterval(()=>{},1000)" api > /tmp/api.log 2>&1`)).toBe(8);
    expect(await find(processes, 'npm run build | tee build.log')).toBe(9);
    expect(await find([running(9, '/bin/bash ./serve.sh --watch')], 'PORT=1 ./serve.sh --watch')).toBe(9);
    expect(await find([running(9, 'npm exec vite')], 'cd web && npx vite')).toBe(9);
    expect(await find([running(9, 'node a b.js --name=x y')], `cd web || exit 1; exec env NAME="a b" node 'a b.js' --name=x\\ y &> "my log.txt" < /dev/null &`)).toBe(9);
    expect(await find([running(9, 'npm run dev -- --port 7001')], 'npm run dev -- --port "$PORT"')).toBe(9);
    expect(await find([running(9, 'zsh -c echo one\\012sleep 100')], 'echo one\nsleep 100')).toBe(9);
  });

  it('is not another one that shares its folder or its first words', async () => {
    const api = 'cd /home/me/projects/shop/api && node server.js';
    const web = 'cd /home/me/projects/shop/web && node dev.js | cat';
    const both = [running(7, 'node server.js'), running(8, `zsh -c ${web}`)];
    expect(await find(both, api, web)).toBe(7);
    expect(await find(both, web, api)).toBe(8);
    expect(await find([running(8, `zsh -c ${web}`)], api, web)).toBeUndefined();
    const dev = [running(7, 'npm run dev'), running(8, 'npm run dev:api')];
    expect(await find(dev, 'npm run dev', 'npm run dev:api')).toBe(7);
    expect(await find(dev, 'npm run dev:api', 'npm run dev')).toBe(8);
  });

  it('is told by its whole line where the shell stays in sight', async () => {
    const both = [running(7, 'powershell.exe -NoProfile -Command npm run dev'), running(8, 'powershell.exe -NoProfile -Command cd web && npm run dev')];
    expect(await find(both, 'npm run dev', 'cd web && npm run dev')).toBe(7);
    expect(await find(both, 'cd web && npm run dev', 'npm run dev')).toBe(8);
  });

  it.skipIf(process.platform === 'win32')('is told from the same line by the folder it runs in', async () => {
    Object.assign(folders, { 7: '/work/api', 8: '/work/web' });
    const both = [running(7, 'npm run dev'), running(8, 'npm run dev')];
    expect(await find(both, 'cd api && npm run dev', 'cd web && npm run dev')).toBe(7);
    expect(await find(both, `cd '/work/web'; npm run dev`, 'cd api && npm run dev')).toBe(8);
    expect(await find(both, 'mkdir -p tmp && cd /work && cd web && npm run dev', 'cd api && npm run dev')).toBe(8);
    expect(await find(both, command('npm run dev', '/work/web'), command('npm run dev', '/work/api'))).toBe(8);
    expect(await find([running(8, 'npm run dev')], 'cd api && npm run dev', 'cd web && npm run dev')).toBeUndefined();
  });

  it('is not one that began before it, or after agy went on', async () => {
    const line = 'npm run dev';
    expect(await find([running(7, line, at - 60_000), running(8, line)], line)).toBe(8);
    expect(await find([running(7, line, at + 60_000)], line)).toBeUndefined();
  });

  it('is nobody when two fit, or none', async () => {
    Object.assign(folders, { 7: '/work', 8: '/work' });
    expect(await find([running(7, 'npm run dev'), running(8, 'npm run dev')], 'npm run dev', 'npm run dev')).toBeUndefined();
    expect(await find([running(7, 'npm run dev')], 'npm run dev', 'npm run dev')).toBeUndefined();
    expect(await find([running(7, 'some-mcp-server --stdio')], 'npm run dev')).toBeUndefined();
  });

  it.each(['console.log("a long script");\n', '>', '"', '\\"', `'"`, 'cd a && ', 'A=1 ', '1 >', '& '])('is found at once for a very long line of %j', async (part) => {
    const script = `cat <<'END' | node\n${part.repeat(50_000)}\nEND`;
    const before = performance.now();
    expect(await find([running(7, `zsh -c ${script}`), running(8, 'node server.js')], script, 'node server.js')).toBe(7);
    expect(performance.now() - before).toBeLessThan(1_500);
  });

  it('is asked of the PowerShell of Windows itself, not of a program of that name in the folder of a project', () => {
    vi.stubEnv('SystemRoot', 'D:\\Windows');
    const { program } = listOfProcesses(4711, true);
    vi.unstubAllEnvs();
    expect(program).toBe('D:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    expect(win32.isAbsolute(program)).toBe(true);
  });

  it('is ended by the taskkill of Windows itself, with everything it started', () => {
    vi.stubEnv('SystemRoot', 'D:\\Windows');
    const { program, args } = endingOnWindows(4711);
    vi.unstubAllEnvs();
    expect(program).toBe('D:\\Windows\\System32\\taskkill.exe');
    expect(args).toEqual(['/PID', '4711', '/T', '/F']);
  });

  it.skipIf(process.platform === 'win32')('is nobody, and Stop says so, when the system starts no program to ask', async () => {
    const command: LeftCommand = { session: 'chat', command: 'npm run dev', folder: tmpdir(), since: 0, until: 1, ended: false };
    vi.stubEnv('MORE_THAN_A_PROGRAM_MAY_BE_GIVEN', 'x'.repeat(4_000_000));
    const stopped = await commandAccess(process.pid, tmpdir()).stop(command, [command]).finally(() => vi.unstubAllEnvs());
    expect(stopped).toBe(false);
  });

  it('is read from what Windows says', () => {
    expect(windowsProcesses('4711 1798646230933 "C:\\Program Files\\nodejs\\node.exe" server.js\r\n12 1798646230999 \r\nnot a process\r\n')).toEqual([
      { pid: 4711, startedAt: 1_798_646_230_933, args: '"C:\\Program Files\\nodejs\\node.exe" server.js' },
      { pid: 12, startedAt: 1_798_646_230_999, args: '' },
    ]);
  });
});

describe('where a command prints', () => {
  const until = Date.parse('2026-12-30T16:00:10Z');
  const command: LeftCommand = { session: 's', command: 'npm run dev', folder: '/work', since: until - 5_000, until, ended: false };
  const step = (n: number, line: string, created_at: string, status = 'RUNNING') =>
    JSON.stringify({ step_index: n, type: 'GENERIC', status, created_at, content: `Created At: x\nTool is running as a background task with task id: s/task-${n}\nTask Description: ${line}\nTask logs are available at: file:///anywhere/task-${n}.log\nLog output:\n` });

  it('is the file of its last start before agy went on', () => {
    const transcript = [step(2, 'npm run dev', '2026-12-30T15:50:00Z'), 'not json', step(6, 'npm run dev', '2026-12-30T16:00:06Z'), step(8, 'npm test', '2026-12-30T16:00:07Z'), step(12, 'npm run dev', '2026-12-30T16:05:00Z')].join('\n');
    expect(findLog(transcript, command, [command])).toBe('task-6.log');
  });

  it('is its own file when the same line was started twice at once', () => {
    const transcript = [step(6, 'npm run dev', '2026-12-30T16:00:06Z'), step(7, 'npm run dev', '2026-12-30T16:00:06Z')].join('\n');
    const second = { ...command };
    expect(findLog(transcript, command, [command, second])).toBe('task-6.log');
    expect(findLog(transcript, second, [command, second])).toBe('task-7.log');
  });

  it('is unknown while agy has not noted it, or for a name that is no file of its own', () => {
    expect(findLog('', command, [command])).toBeUndefined();
    expect(findLog(step(6, 'npm run dev', '2026-12-30T16:00:06Z').replace('s/task-6', 's/../../secret'), command, [command])).toBeUndefined();
  });
});
