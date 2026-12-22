import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { __setApiOverride } from '@moxxy/client-core';
import type { PrivacyChoices } from '@moxxy/desktop-ipc-contract';
import { __resetPrivacyChoicesForTests } from './usePrivacyChoices';
import { AnalyticsTab } from './AnalyticsTab';
import { AnalyticsNoticeHost } from './AnalyticsNoticeHost';
import { AnalyticsStep } from '../onboarding/steps/AnalyticsStep';

const OFF_UNANSWERED: PrivacyChoices = { basicAnalytics: false, featureUsage: false, errorDiagnostics: false, noticeAnswered: false };
const BASIC = 'Basic analytics';
const FEATURES = 'Feature usage';
const DIAGNOSTICS = 'Error diagnostics';
const ALL_OFF = { basicAnalytics: false, featureUsage: false, errorDiagnostics: false };

/** Desktop IPC to the main process is the one boundary stood in here; the
 *  host answers each call with the choices it stored. */
function installHost(initial: PrivacyChoices, answers: Partial<Record<string, PrivacyChoices>> = {}): Array<[string, unknown]> {
  const calls: Array<[string, unknown]> = [];
  __setApiOverride({
    invoke: async (name: string, args: unknown) => {
      calls.push([name, args]);
      if (name === 'privacy.read') return initial;
      return answers[name] ?? initial;
    },
    subscribe: () => () => undefined,
  } as never);
  return calls;
}

afterEach(() => {
  cleanup();
  __resetPrivacyChoicesForTests();
  __setApiOverride(null);
});

describe('Settings → Analytics', () => {
  it('shows all three choices as free switches, off until turned on', async () => {
    installHost({ ...OFF_UNANSWERED, noticeAnswered: true });
    render(<AnalyticsTab />);

    const basic = await screen.findByRole('switch', { name: BASIC });
    expect(basic).toBeEnabled();
    expect(basic).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('switch', { name: DIAGNOSTICS })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('switch', { name: FEATURES })).toBeDisabled();
    expect(screen.queryAllByRole('checkbox')).toEqual([]);
  });

  it.each([
    [BASIC, { basicAnalytics: true }],
    [DIAGNOSTICS, { errorDiagnostics: true }],
  ])('asks the host to turn %s on and shows what it stored', async (name, change) => {
    const stored = { ...OFF_UNANSWERED, noticeAnswered: true, ...change };
    const calls = installHost({ ...OFF_UNANSWERED, noticeAnswered: true }, { 'privacy.update': stored });
    render(<AnalyticsTab />);
    const toggle = await screen.findByRole('switch', { name });

    fireEvent.click(toggle);

    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    expect(calls).toContainEqual(['privacy.update', change]);
  });

  it('asks the host to turn a choice off again', async () => {
    const on = { basicAnalytics: true, featureUsage: false, errorDiagnostics: false, noticeAnswered: true };
    const calls = installHost(on, { 'privacy.update': { ...on, basicAnalytics: false } });
    render(<AnalyticsTab />);
    const toggle = await screen.findByRole('switch', { name: BASIC });
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(toggle);

    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
    expect(calls).toContainEqual(['privacy.update', { basicAnalytics: false }]);
  });

  it('lets feature usage be turned on once basic analytics is on', async () => {
    const on = { basicAnalytics: true, featureUsage: false, errorDiagnostics: false, noticeAnswered: true };
    const calls = installHost(on, { 'privacy.update': { ...on, featureUsage: true } });
    render(<AnalyticsTab />);
    const toggle = await screen.findByRole('switch', { name: FEATURES });

    fireEvent.click(toggle);

    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    expect(calls).toContainEqual(['privacy.update', { featureUsage: true }]);
  });
});

describe('Read more', () => {
  it.each([
    [BASIC, [/random ID made for this installation/i, /setup steps reached/i]],
    [
      FEATURES,
      [
        /built-in tool usage: browser, terminal, bash and computer use/i,
        /attachment categories \(image, audio, document or file\) and how many/i,
        /catalog model name \(for example claude-sonnet-5-5/i,
      ],
    ],
    [
      DIAGNOSTICS,
      [
        /error type, error code/i,
        /how a process ended \(exit code or signal/i,
        /up to 50 recent app actions/i,
      ],
    ],
  ])('opens a window with the exact data for %s and closes it again', async (name, patterns) => {
    installHost({ ...OFF_UNANSWERED, noticeAnswered: true });
    render(<AnalyticsTab />);

    fireEvent.click(await screen.findByRole('button', { name: `Read more about ${name}` }));

    const dialog = await screen.findByRole('dialog', { name });
    for (const pattern of patterns) expect(dialog).toHaveTextContent(pattern);
    expect(dialog).toHaveTextContent(/never your chats/i);
    expect(dialog).toHaveTextContent(/withdraw it at any time/i);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is offered in the notice as well, without changing a switch', async () => {
    const calls = installHost(OFF_UNANSWERED);
    render(<AnalyticsNoticeHost />);

    fireEvent.click(await screen.findByRole('button', { name: `Read more about ${BASIC}` }));

    expect(await screen.findByRole('dialog', { name: BASIC })).toBeInTheDocument();
    expect(calls.filter(([n]) => n !== 'privacy.read')).toEqual([]);
  });
});

describe('the analytics notice after an update', () => {
  it('is shown until it is answered, and saving the choices answers it', async () => {
    const calls = installHost(OFF_UNANSWERED, {
      'privacy.answerNotice': { basicAnalytics: true, featureUsage: true, errorDiagnostics: false, noticeAnswered: true },
    });
    render(<AnalyticsNoticeHost />);

    expect(await screen.findByRole('region', { name: 'Analytics' })).toHaveTextContent(/automatic error reports/i);
    expect(screen.queryAllByRole('checkbox')).toEqual([]);
    expect(screen.getByRole('switch', { name: BASIC })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('switch', { name: FEATURES })).toBeDisabled();
    fireEvent.click(screen.getByRole('switch', { name: BASIC }));
    fireEvent.click(screen.getByRole('switch', { name: FEATURES }));
    fireEvent.click(screen.getByRole('button', { name: 'Save choices' }));

    await waitFor(() => expect(screen.queryByRole('region', { name: 'Analytics' })).not.toBeInTheDocument());
    expect(calls).toContainEqual(['privacy.answerNotice', { basicAnalytics: true, featureUsage: true, errorDiagnostics: false }]);
  });

  it('turning basic analytics off again also clears feature usage', async () => {
    const calls = installHost(OFF_UNANSWERED);
    render(<AnalyticsNoticeHost />);

    await screen.findByRole('region', { name: 'Analytics' });
    fireEvent.click(screen.getByRole('switch', { name: BASIC }));
    fireEvent.click(screen.getByRole('switch', { name: FEATURES }));
    fireEvent.click(screen.getByRole('switch', { name: BASIC }));
    fireEvent.click(screen.getByRole('button', { name: 'Save choices' }));

    await waitFor(() => expect(calls).toContainEqual(['privacy.answerNotice', ALL_OFF]));
  });

  it('closing it keeps everything off', async () => {
    const calls = installHost(OFF_UNANSWERED, { 'privacy.answerNotice': { ...OFF_UNANSWERED, noticeAnswered: true } });
    render(<AnalyticsNoticeHost />);

    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));

    await waitFor(() => expect(screen.queryByRole('region', { name: 'Analytics' })).not.toBeInTheDocument());
    expect(calls).toContainEqual(['privacy.answerNotice', ALL_OFF]);
  });

  it('offers to continue without analytics', async () => {
    const calls = installHost(OFF_UNANSWERED, { 'privacy.answerNotice': { ...OFF_UNANSWERED, noticeAnswered: true } });
    render(<AnalyticsNoticeHost />);

    fireEvent.click(await screen.findByRole('button', { name: 'Continue without' }));

    await waitFor(() => expect(calls).toContainEqual(['privacy.answerNotice', ALL_OFF]));
  });

  it('is not shown once answered', async () => {
    installHost({ ...OFF_UNANSWERED, noticeAnswered: true });
    render(<AnalyticsNoticeHost />);
    await act(async () => undefined);

    expect(screen.queryByRole('region', { name: 'Analytics' })).not.toBeInTheDocument();
  });
});

describe('the analytics step of onboarding', () => {
  it('starts with every switch off, saves the chosen ones and enters the app', async () => {
    const calls = installHost(OFF_UNANSWERED);
    const onDone = vi.fn();
    render(<AnalyticsStep onDone={onDone} />);

    expect(screen.queryAllByRole('checkbox')).toEqual([]);
    expect(screen.getByRole('switch', { name: BASIC })).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(screen.getByRole('switch', { name: DIAGNOSTICS }));
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

    expect(onDone).toHaveBeenCalledOnce();
    await waitFor(() => expect(calls).toContainEqual(['privacy.answerNotice', { ...ALL_OFF, errorDiagnostics: true }]));
  });

  it('continues without analytics, with everything off', async () => {
    const calls = installHost(OFF_UNANSWERED);
    const onDone = vi.fn();
    render(<AnalyticsStep onDone={onDone} />);

    fireEvent.click(screen.getByRole('button', { name: 'Continue without analytics' }));

    expect(onDone).toHaveBeenCalledOnce();
    await waitFor(() => expect(calls).toContainEqual(['privacy.answerNotice', ALL_OFF]));
  });

  it('says what is sent and what never is', () => {
    installHost(OFF_UNANSWERED);
    render(<AnalyticsStep onDone={vi.fn()} />);

    const list = screen.getByRole('list');
    expect(list).toHaveTextContent(/automatic error reports/i);
    expect(list).toHaveTextContent(/needs basic analytics/i);
    expect(list).toHaveTextContent(/never your chats/i);
    expect(screen.getAllByRole('button', { name: /^Read more about/ })).toHaveLength(3);
  });
});
