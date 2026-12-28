/**
 * AgentsPane — the agent's helpers and background commands of one chat: a
 * list, the mini chat of the one picked, and Stop.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { __setApiOverride, chatStore, onShowInChat } from '@moxxy/client-core';
import type { MoxxyApi } from '@moxxy/desktop-ipc-contract';
import type { AgentBackgroundWork, MoxxyEvent } from '@moxxy/sdk';
import { AgentsPane } from './AgentsPane';

afterEach(() => __setApiOverride(null));

let nextWs = 0;
const ws = (): string => `agents-pane-${(nextWs += 1)}`;
let seq = 0;
function event(fields: Record<string, unknown>): MoxxyEvent {
  seq += 1;
  return { id: `p${seq}`, seq, ts: seq * 1000, turnId: 'T1', sessionId: 'S', source: 'plugin', ...fields } as unknown as MoxxyEvent;
}
const helper = (subtype: string, payload: Record<string, unknown>) =>
  event({ type: 'plugin_event', pluginId: '@moxxy/subagents', subtype, payload });
const work = (subtype: string, payload: Record<string, unknown>) =>
  event({ type: 'plugin_event', pluginId: '@moxxy/agent-connection', subtype, payload: { provider: 'claude-code', ...payload } });

function host(running: ReadonlyArray<AgentBackgroundWork>, stop: () => Promise<boolean> = async () => true) {
  const calls: Array<[string, unknown]> = [];
  __setApiOverride({
    invoke: async (cmd: string, args: unknown) => {
      calls.push([cmd, args]);
      if (cmd === 'session.info') return { backgroundWork: running };
      if (cmd === 'session.stopBackgroundWork') return stop();
      return undefined;
    },
    subscribe: () => () => undefined,
  } as unknown as MoxxyApi);
  return calls;
}

function seed(id: string, events: MoxxyEvent[]): void {
  for (const e of events) chatStore.dispatch(id, { type: 'event', event: e });
}

const server: AgentBackgroundWork = { id: 'b1', kind: 'command', label: 'npm run dev' };

describe('AgentsPane', () => {
  it('lists when the agent set itself to come back, above what runs, with the time and how soon', async () => {
    const id = ws();
    const inFiveMinutes = Date.now() + 5 * 60_000 + 30_000;
    __setApiOverride({
      invoke: async (cmd: string) =>
        cmd === 'session.info' ? { backgroundWork: [], scheduledWakeups: [{ id: 'c1', prompt: 'Check CI on main', dueAtMs: inFiveMinutes, recurring: false }] } : undefined,
      subscribe: () => () => undefined,
    } as unknown as MoxxyApi);
    render(<AgentsPane workspaceId={id} />);

    const group = await screen.findByRole('group', { name: 'Scheduled' });
    expect(within(group).getByText('Check CI on main')).toBeTruthy();
    expect(within(group).getByText(/^Back at .+ · in 5 min$/)).toBeTruthy();
    expect(screen.queryByText('No background work in this chat yet')).toBeNull();
  });

  it('says there is nothing yet when the agent ran no helper and no background command', () => {
    host([]);
    render(<AgentsPane workspaceId={ws()} />);
    expect(screen.getByText('No background work in this chat yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /commands?$/ })).toBeNull();
  });

  it("folds consecutive tool calls in a helper's mini chat without hiding its messages or answer", async () => {
    const id = ws();
    host([]);
    seed(id, [
      helper('subagent_started', { childSessionId: 'sub-1', label: 'List files', agentType: 'Explore', prompt: 'list the files' }),
      helper('subagent_message', { childSessionId: 'sub-1', text: 'Listing the folder.' }),
      helper('subagent_tool_call', { childSessionId: 'sub-1', name: 'Bash', input: { command: 'ls' } }),
      helper('subagent_tool_call', { childSessionId: 'sub-1', name: 'Glob', input: { pattern: '*.txt' } }),
      helper('subagent_message', { childSessionId: 'sub-1', text: 'Checking the file.' }),
      helper('subagent_tool_call', { childSessionId: 'sub-1', name: 'Read', input: { path: 'notes.txt' } }),
      helper('subagent_completed', { childSessionId: 'sub-1', text: 'Two files.', stopReason: 'end_turn' }),
    ]);
    render(<AgentsPane workspaceId={id} />);

    expect(screen.queryByRole('button', { name: /commands?$/ })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /List files/ }));

    const detail = screen.getByRole('region', { name: 'List files' });
    expect(within(detail).getByText('list the files')).toBeTruthy();
    const firstGroup = within(detail).getByRole('button', { name: '2 tool calls', expanded: false });
    const secondGroup = within(detail).getByRole('button', { name: '1 tool call', expanded: false });
    expect(detail).toHaveTextContent(/Listing the folder\.\s*2 tool calls\s*Checking the file\.\s*1 tool call\s*Two files\./);
    expect(within(detail).queryByRole('list')).toBeNull();

    fireEvent.click(firstGroup);
    expect(firstGroup).toHaveAttribute('aria-expanded', 'true');
    const calls = within(detail).getByRole('list');
    expect(within(calls).getAllByRole('listitem').map((row) => row.textContent)).toEqual(['Bashcommand="ls"', 'Globpattern="*.txt"']);
    expect(secondGroup).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(secondGroup);
    expect(within(detail).getByText('Read')).toBeInTheDocument();
    fireEvent.click(firstGroup);
    expect(firstGroup).toHaveAttribute('aria-expanded', 'false');
    expect(within(detail).queryByText('Bash')).toBeNull();
    expect(within(detail).getByText('Read')).toBeInTheDocument();
    expect(within(detail).queryByRole('button', { name: 'Stop' })).toBeNull();
    fireEvent.click(within(detail).getByRole('button', { name: 'All work' }));
    expect(screen.queryByRole('region', { name: 'List files' })).toBeNull();
  });

  it('keeps an open call group expanded as a running helper adds to it', async () => {
    const id = ws();
    host([]);
    seed(id, [
      helper('subagent_started', { childSessionId: 'sub-1', label: 'Inspect files' }),
      helper('subagent_tool_call', { childSessionId: 'sub-1', name: 'Glob', input: { pattern: '*.txt' } }),
    ]);
    render(<AgentsPane workspaceId={id} />);

    fireEvent.click(await screen.findByRole('button', { name: /Inspect files/ }));
    expect(screen.queryByText('Working…')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Looking for \.txt files/, expanded: false }));
    act(() => seed(id, [helper('subagent_tool_call', { childSessionId: 'sub-1', name: 'Read', input: { path: 'notes.txt' } })]));

    expect(screen.getByRole('button', { name: /Reading notes\.txt/, expanded: true })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    act(() => seed(id, [helper('subagent_completed', { childSessionId: 'sub-1', text: 'Found the file.' })]));
    expect(screen.getByRole('button', { name: '2 tool calls', expanded: true })).toBeInTheDocument();
    expect(screen.getByText('Found the file.')).toBeVisible();
  });

  it('keeps helpers visible above a collapsed group of background commands', async () => {
    const id = ws();
    const watcher: AgentBackgroundWork = { id: 'b2', kind: 'command', label: 'npm run watch' };
    host([server, watcher]);
    seed(id, [helper('subagent_started', { childSessionId: 'sub-1', label: 'Inspect files' })]);
    render(<AgentsPane workspaceId={id} />);

    const running = within(await screen.findByRole('group', { name: 'Running' }));
    expect(running.getByRole('button', { name: /Inspect files/ })).toBeVisible();
    const commands = await running.findByRole('button', { name: '2 commands', expanded: false });
    expect(running.queryByRole('button', { name: /npm run/ })).toBeNull();
    fireEvent.click(commands);
    expect(running.getAllByRole('button', { name: /npm run/ }).map((row) => row.textContent)).toEqual([
      expect.stringContaining('npm run watch'),
      expect.stringContaining('npm run dev'),
    ]);
    fireEvent.click(commands);
    expect(running.queryByRole('button', { name: /npm run/ })).toBeNull();
  });

  it('keeps each section expanded by choice through updates and a trip to command output', async () => {
    const id = ws();
    const user = userEvent.setup();
    host([server]);
    const done = (id: string, label: string) =>
      work('background_work_ended', { id, kind: 'command', label, status: 'completed', output: 'Finished' });
    seed(id, [done('b0', 'npm test')]);
    render(<AgentsPane workspaceId={id} />);

    const earlier = () => within(screen.getByRole('group', { name: 'Earlier' }));
    const running = () => within(screen.getByRole('group', { name: 'Running' }));
    const previous = earlier().getByRole('button', { name: '1 command', expanded: false });
    previous.focus();
    await user.keyboard('{Enter}');
    await running().findByRole('button', { name: '1 command', expanded: false });
    await user.click(earlier().getByRole('button', { name: /npm test/ }));
    expect(screen.getByText('Finished')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'All work' }));
    expect(earlier().getByRole('button', { name: '1 command', expanded: true })).toBeVisible();
    expect(running().getByRole('button', { name: '1 command', expanded: false })).toBeVisible();

    act(() => seed(id, [done(server.id, server.label)]));
    expect(screen.queryByRole('group', { name: 'Running' })).toBeNull();
    const two = earlier().getByRole('button', { name: '2 commands', expanded: true });
    expect(earlier().getByRole('button', { name: /npm run dev/ })).toBeVisible();
    two.focus();
    await user.keyboard(' ');
    expect(two).toHaveFocus();
    expect(two).toHaveAttribute('aria-expanded', 'false');
    act(() => seed(id, [done('b3', 'npm run build')]));
    expect(earlier().getByRole('button', { name: '3 commands', expanded: false })).toBe(two);
  });

  it('stops a command that runs in the background, and shows what an ended one printed', async () => {
    const id = ws();
    const calls = host([server]);
    seed(id, [
      work('background_work', { work: [server] }),
      work('background_work_ended', { id: 'b0', kind: 'command', label: 'npm test', status: 'failed', output: '1 failed' }),
    ]);
    render(<AgentsPane workspaceId={id} />);

    fireEvent.click(await within(screen.getByRole('group', { name: 'Running' })).findByRole('button', { name: '1 command' }));
    fireEvent.click(screen.getByRole('button', { name: /npm run dev/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    });
    expect(calls).toContainEqual(['session.stopBackgroundWork', { workspaceId: id, workId: 'b1' }]);

    fireEvent.click(screen.getByRole('button', { name: 'All work' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Earlier' })).getByRole('button', { name: '1 command' }));
    fireEvent.click(screen.getByRole('button', { name: /npm test/ }));
    expect(screen.getByText('1 failed')).toBeTruthy();
  });

  it('says when a running work could not be stopped, and lets the person try again', async () => {
    const id = ws();
    let answer: (stopped: boolean) => void = () => undefined;
    host([server, { id: 'b2', kind: 'command', label: 'npm run watch' }], () => new Promise((resolve) => (answer = resolve)));
    render(<AgentsPane workspaceId={id} />);
    fireEvent.click(await screen.findByRole('button', { name: '2 commands' }));
    const open = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));
    const stop = () => screen.getByRole('button', { name: 'Stop' });

    open(/npm run dev/);
    fireEvent.click(stop());
    await act(async () => answer(false));
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't stop it. It is still running.");
    expect(stop()).toBeEnabled();
    open(/All work/);
    open(/npm run watch/);
    expect(screen.queryByRole('alert')).toBeNull();

    open(/All work/);
    open(/npm run dev/);
    fireEvent.click(stop());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(/Stopping…$/)).toBeVisible();
    await act(async () => answer(false));
    expect(screen.getByRole('alert')).toBeVisible();
    act(() => seed(id, [work('background_work_ended', { id: 'b1', kind: 'command', label: 'npm run dev', status: 'completed' })]));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  /** Opens the output of the one running command of a chat whose host answers `printed.current`. */
  async function openRunning(printed: { current: string | null }) {
    const id = ws();
    __setApiOverride({
      invoke: async (cmd: string) => {
        if (cmd === 'session.info') return { backgroundWork: [server] };
        if (cmd === 'session.readBackgroundOutput') return printed.current;
        return undefined;
      },
      subscribe: () => () => undefined,
    } as unknown as MoxxyApi);
    seed(id, [work('background_work', { work: [server] })]);
    render(<AgentsPane workspaceId={id} />);
    fireEvent.click(await screen.findByRole('button', { name: '1 command' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /npm run dev/ }));
    });
    return id;
  }

  it('shows what a running command prints while it runs, then how it ended', async () => {
    const printed = { current: 'compiling\n' as string | null };
    const id = await openRunning(printed);
    const output = await screen.findByLabelText('Output');
    expect(output).toHaveTextContent('compiling');

    printed.current = 'compiling\nready on http://localhost:5173\n';
    await waitFor(() => expect(output).toHaveTextContent('ready on http://localhost:5173'), { timeout: 3000 });

    act(() => seed(id, [work('background_work_ended', { id: 'b1', kind: 'command', label: 'npm run dev', status: 'failed', output: 'port 5173 is taken' })]));
    expect(screen.getByLabelText('Output')).toHaveTextContent('port 5173 is taken');
  });

  it('says when a running command has printed nothing yet, and when its agent does not show it as it runs', async () => {
    const printed = { current: '' as string | null };
    await openRunning(printed);
    expect(await screen.findByText('Running. It has printed nothing yet.')).toBeVisible();

    printed.current = null;
    cleanup();
    await openRunning(printed);
    expect(await screen.findByText('Running. Its output shows here once it ends.')).toBeVisible();
  });

  it('keeps the newest output in view until the person scrolls up', async () => {
    const printed = { current: 'one\n' as string | null };
    await openRunning(printed);
    const output = await screen.findByLabelText('Output');
    const size = { scrollHeight: 400, clientHeight: 100 };
    for (const key of ['scrollHeight', 'clientHeight'] as const) Object.defineProperty(output, key, { configurable: true, get: () => size[key] });

    printed.current = 'one\ntwo\n';
    await waitFor(() => expect(output).toHaveTextContent('two'), { timeout: 3000 });
    expect(output.scrollTop).toBe(400);

    output.scrollTop = 50;
    fireEvent.scroll(output);
    printed.current = 'one\ntwo\nthree\n';
    await waitFor(() => expect(output).toHaveTextContent('three'), { timeout: 3000 });
    expect(output.scrollTop).toBe(50);
  });

  it("names a command once, when the agent's summary of it only repeats the command", async () => {
    const id = ws();
    host([]);
    seed(id, [
      work('background_work_ended', { id: 'b0', kind: 'command', label: 'npm test', status: 'completed', summary: 'npm test', output: 'ok' }),
      work('background_work_ended', { id: 'b9', kind: 'command', label: 'npm run e2e', status: 'failed', summary: 'exit code 1', output: 'boom' }),
    ]);
    render(<AgentsPane workspaceId={id} />);

    fireEvent.click(await screen.findByRole('button', { name: '2 commands' }));
    fireEvent.click(screen.getByRole('button', { name: /npm test/ }));
    expect(screen.getAllByText('npm test')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'All work' }));
    fireEvent.click(screen.getByRole('button', { name: /npm run e2e/ }));
    expect(screen.getByText('exit code 1')).toBeTruthy();
  });

  it('points back at the turn the agent opened when the work ended', async () => {
    const id = ws();
    host([]);
    seed(id, [
      helper('subagent_started', { childSessionId: 'sub-1', label: 'List files', agentType: 'Explore' }),
      helper('subagent_completed', { childSessionId: 'sub-1', text: 'Two files.', stopReason: 'end_turn' }),
      event({ type: 'user_prompt', source: 'system', id: 'turn-2', text: 'x', origin: { kind: 'agent', name: 'x', workId: 'sub-1' } }),
    ]);
    const shown: string[] = [];
    const off = onShowInChat((_ws, eventId) => shown.push(eventId));
    render(<AgentsPane workspaceId={id} />);

    fireEvent.click(await screen.findByRole('button', { name: /List files/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Show in chat' }));

    await waitFor(() => expect(shown).toEqual(['turn-2']));
    off();
  });
});
