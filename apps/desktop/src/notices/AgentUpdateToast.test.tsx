/**
 * The toast about the active agent's CLI: where it stands, the action that
 * fixes it, and closing it until the vendor publishes another version.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { __resetAgentClisForTests, __setApiOverride } from '@moxxy/client-core';
import type { AgentCliReport, SessionInfo } from '@moxxy/sdk';
import { AgentUpdateToast } from './AgentUpdateToast';
import { agentCliCards, useAgentCliNotices } from '../chat/useAgentCliNotice';
import { __resetToastsForTests, getToasts } from './toast-store';

afterEach(() => {
  __resetAgentClisForTests();
  __setApiOverride(null);
  __resetToastsForTests();
});

const info = (agentCli: AgentCliReport): SessionInfo =>
  ({
    activeProvider: 'codex-agent',
    providers: [{ name: 'codex-agent', agentName: 'Codex', models: [], authKind: 'oauth', supportsLiveModelDiscovery: false, agentCli }],
  }) as unknown as SessionInfo;

const report = (over: Partial<AgentCliReport>): AgentCliReport => ({
  state: 'update-available',
  command: 'codex',
  installed: '0.155.1',
  latest: '0.162.1',
  minimum: '0.155.1',
  checkedAt: 1,
  ...over,
});

function host(prefs: Record<string, unknown> = {}, run: unknown = { ok: true, message: 'Updated' }) {
  const calls: Array<[string, unknown]> = [];
  __setApiOverride({
    invoke: async (cmd: string, args: unknown) => {
      calls.push([cmd, args]);
      if (cmd === 'prefs.read') return { dismissedAgentUpdates: {}, ...prefs };
      if (cmd === 'prefs.update') return { dismissedAgentUpdates: {}, ...prefs, ...(args as object) };
      if (cmd === 'agents.run') return run;
      return undefined;
    },
    subscribe: () => () => undefined,
  } as never);
  return calls;
}

function Bar({ sessionInfo }: { readonly sessionInfo: SessionInfo }): JSX.Element | null {
  const notices = useAgentCliNotices(sessionInfo);
  return (
    <>
      {notices.map((notice) => (
        <AgentUpdateToast key={notice.notice.provider} notice={notice} />
      ))}
    </>
  );
}

describe('the agent CLI toast', () => {
  it('only keeps Try again while the new report still allows the update', () => {
    const failed = {
      action: 'update' as const, retry: 'update' as const, running: false, error: 'Offline', note: null, line: null, fraction: null,
    };
    const cards = (over: Partial<AgentCliReport>) => agentCliCards(info(report(over)), { 'codex-agent': failed });
    expect(cards({})[0]?.job).toBe(failed);
    expect(cards({ origin: 'app', path: '/usr/local/bin/codex' })).toEqual([]);
    expect(cards({ state: 'current' })).toEqual([]);
    expect(cards({ manualUpdate: 'update it with mise' })).toMatchObject([{ notice: { action: null }, job: undefined }]);
    expect(cards({ state: 'update-required', knownIssue: { version: '0.170.0', reason: 'Cannot start' } }))
      .toMatchObject([{ notice: { action: null }, job: undefined }]);
  });

  it('names the copy it is about and offers no button for one inside an app', async () => {
    const calls = host();
    const inside = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex';
    render(<Bar sessionInfo={info(report({ state: 'update-required', installed: '0.150.0', path: inside, origin: 'app' }))} />);

    const bar = await screen.findByTestId('agent-update-toast');
    expect(bar).toHaveAttribute('title', expect.stringContaining(inside));
    expect(bar).toHaveTextContent(`0.150.0 is older than Moxxy works with — it is part of ChatGPT.app, which updates it`);
    expect(screen.queryByRole('button')).toBeNull();
    expect(calls.some(([cmd]) => cmd === 'agents.run')).toBe(false);
  });

  it('offers the update the vendor published, in the words the terminal uses', async () => {
    const calls = host();
    render(<Bar sessionInfo={info(report({}))} />);

    const bar = await screen.findByTestId('agent-update-toast');
    expect(bar).toHaveTextContent('Update available: Codex');
    expect(screen.getByText('v0.155.1 → v0.162.1')).toBeInTheDocument();
    const update = screen.getByRole('button', { name: 'Update Codex' });
    expect(update).toHaveClass('btn-primary');
    fireEvent.click(update);
    await waitFor(() => expect(calls).toContainEqual(['agents.run', { provider: 'codex-agent', action: 'update' }]));
  });

  it('gives every agent with an update its own card, the active one first', async () => {
    host();
    const two = {
      activeProvider: 'codex-agent',
      providers: [
        { name: 'claude-code', agentName: 'Claude Code', models: [], agentCli: report({ command: 'claude', installed: '2.1.314', latest: '2.1.316' }) },
        { name: 'codex-agent', agentName: 'Codex', models: [], agentCli: report({}) },
      ],
    } as unknown as SessionInfo;
    render(<Bar sessionInfo={two} />);

    const cards = await screen.findAllByTestId('agent-update-toast');
    expect(cards.map((card) => card.getAttribute('data-provider'))).toEqual(['codex-agent', 'claude-code']);
    expect(cards[1]).toHaveTextContent('v2.1.314 → v2.1.316');
  });

  it('says the agent is ready once the update it ran went well', async () => {
    host({}, { ok: true, outcome: 'updated', message: 'Done' });
    render(<Bar sessionInfo={info(report({}))} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Update Codex' }));
    await waitFor(() => expect(getToasts()).toMatchObject([{ tone: 'success', title: 'Codex is ready' }]));
  });

  it('keeps a failed update on the card, with no word of success', async () => {
    host({}, { ok: false, message: 'npm could not write there' });
    render(<Bar sessionInfo={info(report({}))} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Update Codex' }));
    expect(await screen.findByText('npm could not write there')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Update Codex' })).toHaveTextContent('Try again');
    expect(getToasts()).toEqual([]);
  });

  it('says calmly that an update changed nothing, keeps the card once the offer goes, and can check again', async () => {
    const message = 'Codex is still 0.155.1. A new version may show after a restart.';
    const calls = host({}, { ok: true, outcome: 'unchanged', message });
    const { rerender } = render(<Bar sessionInfo={info(report({}))} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Update Codex' }));
    await screen.findByText('Update finished: Codex');

    rerender(<Bar sessionInfo={info(report({ state: 'current', latest: '0.155.1' }))} />);

    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.getByTestId('agent-update-toast')).not.toHaveAttribute('data-failed');
    expect(getToasts()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Check Codex again' }));
    await waitFor(() => expect(calls).toContainEqual(['agents.check', undefined]));
    await waitFor(() => expect(screen.queryByTestId('agent-update-toast')).toBeNull());
  });

  it('closes how an update ended, leaving the offer for that version alone', async () => {
    const calls = host({}, { ok: false, message: 'npm could not write there' });
    render(<Bar sessionInfo={info(report({}))} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Update Codex' }));
    await screen.findByText('Update failed: Codex');

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(await screen.findByText('Update available: Codex')).toBeInTheDocument();
    expect(calls.some(([cmd]) => cmd === 'prefs.update')).toBe(false);
  });

  it('can close a failure whose newest version nobody knows', async () => {
    host({}, { ok: false, message: 'offline' });
    render(<Bar sessionInfo={info(report({ state: 'update-required', installed: '0.150.0', latest: null }))} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Update Codex' }));
    await screen.findByText('Update failed: Codex');

    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });

  it('offers the install when the update took the copy with it', async () => {
    const calls = host({}, { ok: false, outcome: 'gone', message: 'Codex no longer runs after the update; install it again.' });
    const { rerender } = render(<Bar sessionInfo={info(report({}))} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Update Codex' }));
    await screen.findByText('Update failed: Codex');
    rerender(<Bar sessionInfo={info(report({ state: 'missing', installed: null, latest: null }))} />);

    const install = screen.getByRole('button', { name: 'Install Codex' });
    expect(install).toHaveTextContent('Install');
    fireEvent.click(install);

    await waitFor(() => expect(calls).toContainEqual(['agents.run', { provider: 'codex-agent', action: 'install' }]));
  });

  const doesNotStart = (over: Partial<AgentCliReport>) => info(report({ state: 'unknown', installed: null, latest: null, path: '/tools/codex', ...over }));

  it.each([
    ['update', 'Update it to put it right.', 'Update Codex'],
    ['install', 'Install it again to use it.', 'Install Codex'],
  ] as const)('brings back an agent that does not start: %s', async (repair, detail, button) => {
    const calls = host();
    render(<Bar sessionInfo={doesNotStart({ repair })} />);

    const card = await screen.findByTestId('agent-update-toast');
    expect(card).toHaveTextContent('Codex does not start');
    expect(card).toHaveTextContent(detail);
    fireEvent.click(screen.getByRole('button', { name: button }));

    await waitFor(() => expect(calls).toContainEqual(['agents.run', { provider: 'codex-agent', action: repair }]));
  });

  it('says what to do about an agent that does not start when Moxxy cannot bring it back', async () => {
    host();
    render(<Bar sessionInfo={doesNotStart({ repair: 'by-hand', manualUpdate: 'update it with mise' })} />);

    const card = await screen.findByTestId('agent-update-toast');
    expect(card).toHaveTextContent('Codex does not start');
    expect(card).toHaveTextContent('update it with mise');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('stays when the update left an agent that does not start, and offers it again', async () => {
    const calls = host({}, { ok: false, message: 'Codex does not start after the update; update it again.' });
    const { rerender } = render(<Bar sessionInfo={info(report({}))} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Update Codex' }));
    await screen.findByText('Update failed: Codex');
    rerender(<Bar sessionInfo={doesNotStart({ repair: 'update' })} />);

    expect(screen.getByTestId('agent-update-toast')).toHaveTextContent('Codex does not start after the update; update it again.');
    fireEvent.click(screen.getByRole('button', { name: 'Update Codex' }));

    await waitFor(() => expect(calls.filter(([cmd]) => cmd === 'agents.run')).toHaveLength(2));
  });

  it('names a failed install as an install after its offer goes', async () => {
    const calls = host({}, { ok: false, message: 'no network' });
    const { rerender } = render(<Bar sessionInfo={info(report({ state: 'missing', installed: null, latest: null }))} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Install Codex' }));
    await screen.findByText('Install failed: Codex');
    rerender(<Bar sessionInfo={info(report({ state: 'current' }))} />);

    expect(screen.getByText('Install failed: Codex')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Install Codex' }));

    await waitFor(() => expect(calls.filter(([cmd]) => cmd === 'agents.run').at(-1)).toEqual(['agents.run', { provider: 'codex-agent', action: 'install' }]));
  });

  it('stays closed for that version once closed', async () => {
    const calls = host();
    render(<Bar sessionInfo={info(report({}))} />);

    await screen.findByTestId('agent-update-toast');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Close' })));

    expect(calls).toContainEqual(['prefs.update', { dismissedAgentUpdates: { 'codex-agent': '0.162.1' } }]);
    expect(screen.queryByTestId('agent-update-toast')).toBeNull();
  });

  it('shows again for a newer version', async () => {
    host({ dismissedAgentUpdates: { 'codex-agent': '0.160.0' } });
    render(<Bar sessionInfo={info(report({}))} />);

    expect(await screen.findByTestId('agent-update-toast')).toBeInTheDocument();
  });

  it('cannot be closed when the agent cannot work without it', async () => {
    host({ dismissedAgentUpdates: { 'codex-agent': '0.162.1' } });
    render(<Bar sessionInfo={info(report({ state: 'update-required', installed: '0.150.0' }))} />);

    expect(await screen.findByTestId('agent-update-toast')).toHaveTextContent('Update required: Codex');
    expect(screen.getByText('v0.150.0 → v0.162.1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  describe('a version Moxxy knows breaks', () => {
    const knownIssue = { version: '0.170.0', reason: 'Does not answer in Moxxy' };
    const broken = () => info(report({ state: 'current', installed: '0.170.0', latest: '0.170.0', knownIssue }));

    it('shows no card while the newest is held back and the installed one works', async () => {
      const calls = host();
      render(<Bar sessionInfo={info(report({ state: 'current', installed: '0.162.1', latest: '0.162.1', knownIssue }))} />);

      await act(async () => undefined);
      expect(screen.queryByTestId('agent-update-toast')).toBeNull();
      expect(calls.some(([cmd]) => cmd === 'agents.run')).toBe(false);
    });

    it('says calmly that the installed one may not work, with nothing to run', async () => {
      const calls = host();
      render(<Bar sessionInfo={broken()} />);

      const card = await screen.findByTestId('agent-update-toast');
      expect(card).toHaveTextContent('Codex 0.170.0 may not work well with Moxxy');
      expect(card).toHaveTextContent('Does not answer in Moxxy. A fixed version is on the way.');
      expect(screen.queryByRole('button', { name: 'Update Codex' })).toBeNull();
      expect(calls.some(([cmd]) => cmd === 'agents.run')).toBe(false);
    });

    it('stays closed for that version once closed', async () => {
      const calls = host();
      render(<Bar sessionInfo={broken()} />);

      await screen.findByTestId('agent-update-toast');
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Close' })));

      expect(calls).toContainEqual(['prefs.update', { dismissedAgentUpdates: { 'codex-agent': '0.170.0' } }]);
      expect(screen.queryByTestId('agent-update-toast')).toBeNull();
    });
  });
});
