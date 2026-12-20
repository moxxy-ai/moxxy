import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { __setApiOverride } from '@moxxy/client-core';
import type { PrivacyChoices } from '@moxxy/desktop-ipc-contract';
import { __resetPrivacyChoicesForTests, changePrivacy } from './usePrivacyChoices';
import { AnalyticsSection } from './AnalyticsSection';
import { AnalyticsTab } from './AnalyticsTab';
import { AnalyticsNoticeHost } from './AnalyticsNoticeHost';
import { AnalyticsStep } from '../onboarding/steps/AnalyticsStep';

const OFF_UNANSWERED: PrivacyChoices = { basicAnalytics: false, featureUsage: false, errorDiagnostics: false, noticeAnswered: false };
const ESSENTIAL = 'Basic analytics';
const OPTIONAL = 'Feature usage';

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
  it('lists the essential data first and the optional data below it, both off', async () => {
    installHost({ ...OFF_UNANSWERED, noticeAnswered: true });
    render(<AnalyticsTab />);

    const essential = await screen.findByRole('switch', { name: ESSENTIAL });
    const optional = screen.getByRole('switch', { name: OPTIONAL });
    await waitFor(() => expect(essential).toHaveAttribute('aria-checked', 'false'));
    expect(optional).toHaveAttribute('aria-checked', 'false');
    expect(optional).toBeDisabled();
    expect(screen.getByText(/connection and sign-in types/i)).toBeInTheDocument();
    const diagnostics = screen.getByRole('switch', { name: 'Error diagnostics' });
    expect(diagnostics).toBeEnabled();
    expect(diagnostics).toHaveAttribute('aria-checked', 'false');
  });

  it('asks the host to turn the essential data on and shows what it stored', async () => {
    const calls = installHost(
      { ...OFF_UNANSWERED, noticeAnswered: true },
      { 'privacy.update': { basicAnalytics: true, featureUsage: false, errorDiagnostics: false, noticeAnswered: true } },
    );
    render(<AnalyticsTab />);
    const essential = await screen.findByRole('switch', { name: ESSENTIAL });

    fireEvent.click(essential);

    await waitFor(() => expect(essential).toHaveAttribute('aria-checked', 'true'));
    expect(calls).toContainEqual(['privacy.update', { basicAnalytics: true }]);
    expect(screen.getByRole('switch', { name: OPTIONAL })).not.toBeDisabled();
  });
});

describe('the analytics notice after an update', () => {
  it('is shown until it is answered, and turning it on answers it', async () => {
    const calls = installHost(OFF_UNANSWERED, {
      'privacy.answerNotice': { basicAnalytics: true, featureUsage: false, errorDiagnostics: false, noticeAnswered: true },
    });
    render(<AnalyticsNoticeHost />);

    expect(await screen.findByRole('region', { name: 'Analytics' })).toHaveTextContent(/automatic error reports/i);
    expect(screen.getByText(/connection and sign-in types/i)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('checkbox', { name: ESSENTIAL }));
    fireEvent.click(screen.getByRole('button', { name: 'Save choices' }));

    await waitFor(() => expect(screen.queryByRole('region', { name: 'Analytics' })).not.toBeInTheDocument());
    expect(calls).toContainEqual(['privacy.answerNotice', { basicAnalytics: true, featureUsage: false, errorDiagnostics: false }]);
  });

  it('closing it leaves analytics off', async () => {
    const calls = installHost(OFF_UNANSWERED, {
      'privacy.answerNotice': { ...OFF_UNANSWERED, noticeAnswered: true },
    });
    render(<AnalyticsNoticeHost />);

    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));

    await waitFor(() => expect(screen.queryByRole('region', { name: 'Analytics' })).not.toBeInTheDocument());
    expect(calls).toContainEqual(['privacy.answerNotice', { basicAnalytics: false, featureUsage: false, errorDiagnostics: false }]);
  });

  it('offers to continue without analytics', async () => {
    const calls = installHost(OFF_UNANSWERED, {
      'privacy.answerNotice': { ...OFF_UNANSWERED, noticeAnswered: true },
    });
    render(<AnalyticsNoticeHost />);

    fireEvent.click(await screen.findByRole('button', { name: 'Continue without' }));

    await waitFor(() => expect(calls).toContainEqual(['privacy.answerNotice', { basicAnalytics: false, featureUsage: false, errorDiagnostics: false }]));
  });

  it('is not shown once answered', async () => {
    installHost({ ...OFF_UNANSWERED, noticeAnswered: true });
    render(<AnalyticsNoticeHost />);
    await act(async () => undefined);

    expect(screen.queryByRole('region', { name: 'Analytics' })).not.toBeInTheDocument();
  });
});

describe('the analytics step of onboarding', () => {
  it('turns the essential data on and enters the app', async () => {
    const calls = installHost(OFF_UNANSWERED);
    const onDone = vi.fn();
    render(<AnalyticsStep onDone={onDone} />);

    fireEvent.click(screen.getByRole('checkbox', { name: ESSENTIAL }));
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

    expect(onDone).toHaveBeenCalledOnce();
    await waitFor(() => expect(calls).toContainEqual(['privacy.answerNotice', { basicAnalytics: true, featureUsage: false, errorDiagnostics: false }]));
  });

  it('continues without analytics, which stays off', async () => {
    const calls = installHost(OFF_UNANSWERED);
    const onDone = vi.fn();
    render(<AnalyticsStep onDone={onDone} />);

    fireEvent.click(screen.getByRole('button', { name: 'Continue without analytics' }));

    expect(onDone).toHaveBeenCalledOnce();
    await waitFor(() => expect(calls).toContainEqual(['privacy.answerNotice', { basicAnalytics: false, featureUsage: false, errorDiagnostics: false }]));
  });

  it('says what is sent and what never is', () => {
    installHost(OFF_UNANSWERED);
    render(<AnalyticsStep onDone={vi.fn()} />);

    const list = screen.getByRole('list');
    expect(list).toHaveTextContent(/automatic error reports/i);
    expect(list).toHaveTextContent(/never your chats/i);
  });
});

it('explains which data carries the analytics ID and what can still be sent manually', () => {
  render(
    <AnalyticsSection
      basicAnalytics={false}
      featureUsage={false}
      errorDiagnostics={false}
      onDiagnosticsChange={(errorDiagnostics) => changePrivacy({ errorDiagnostics })}
      onBasicAnalyticsChange={(basicAnalytics) => changePrivacy({ basicAnalytics })}
      onFeatureUsageChange={(featureUsage) => changePrivacy({ featureUsage })}
    />,
  );
  expect(screen.getByText(/reports never include the analytics ID/i)).toHaveTextContent(/send a report manually/i);
});
