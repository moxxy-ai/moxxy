import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { __setApiOverride } from '@moxxy/client-core';
import type { CapturedError, ErrorReport, ErrorReportSendResult } from '@moxxy/desktop-ipc-contract';
import { ToastStack } from '../notices/ToastStack';
import { dismissToast, getToasts } from '../notices/toast-store';
import { SendFailureNotice } from './SendFailureNotice';
import { ErrorBoundary } from '../ErrorBoundary';
import { CrashReportNotice } from './CrashReportNotice';
import { useReportSending } from './useReportSending';
import { CrashReportNoticeHost } from './CrashReportNoticeHost';

const REPORT: ErrorReport = {
  id: '6f0c1f5e-3b7a-4a5e-9a51-2c1d7e0b9a10',
  kind: 'error',
  errorType: 'TypeError',
  process: 'renderer',
  appVersion: '0.50.0',
  platform: 'darwin',
  arch: 'arm64',
  environment: 'production',
  occurredAt: '2026-12-20T10:00:00.000Z',
  frames: [{ file: 'app:///dist/assets/index-abc.js', function: 'Chat', line: 12, column: 4 }],
};
const CRASH: ErrorReport = { ...REPORT, kind: 'crash', errorType: 'RendererGone', errorCode: 'oom', frames: [] };

interface HostAnswers {
  readonly capture?: CapturedError;
  readonly sends?: ErrorReportSendResult[];
  readonly pendingCrash?: ErrorReport | null;
}

/** Desktop IPC to the main process is the one boundary stood in here: the
 *  host owns building and sending reports, the window only shows them. */
function installHost(answers: HostAnswers): Array<[string, unknown]> {
  const calls: Array<[string, unknown]> = [];
  const sends = [...(answers.sends ?? [])];
  __setApiOverride({
    invoke: async (name: string, args: unknown) => {
      calls.push([name, args]);
      if (name === 'errorReport.capture') return answers.capture;
      if (name === 'errorReport.send') return sends.shift() ?? 'failed';
      if (name === 'errorReport.pendingCrash') return answers.pendingCrash ?? null;
      return undefined;
    },
    subscribe: () => () => undefined,
  } as never);
  return calls;
}

function Broken(): JSX.Element {
  const error = new TypeError('secret chat text in /Users/someone/notes.md');
  (error as Error & { code?: string }).code = 'E_CHAT';
  throw error;
}

function renderBroken(): void {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  render(
    <ErrorBoundary>
      <Broken />
    </ErrorBoundary>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  __setApiOverride(null);
});

describe('reporting an error from the error screen', () => {
  it('hands the host the error without its message, and sends only after the person saw the report', async () => {
    const calls = installHost({ capture: { report: REPORT, autoSent: false, canSend: true }, sends: ['sent'] });
    renderBroken();

    fireEvent.click(await screen.findByRole('button', { name: 'Send report' }));
    const preview = screen.getByLabelText('Report contents');
    expect(JSON.parse(preview.textContent ?? '')).toEqual(REPORT);
    expect(calls.filter(([name]) => name === 'errorReport.send')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('Report sent. Thank you.')).toBeInTheDocument();
    const capture = calls.find(([name]) => name === 'errorReport.capture')?.[1] as {
      process: string;
      error: Record<string, unknown>;
    };
    expect(capture.process).toBe('renderer');
    expect(capture.error.name).toBe('TypeError');
    expect(capture.error.code).toBe('E_CHAT');
    expect(Object.keys(capture.error).sort()).toEqual(['code', 'name', 'stack']);
    expect(calls).toContainEqual(['errorReport.send', { report: REPORT }]);
  });

  it('can go back without sending', async () => {
    const calls = installHost({ capture: { report: REPORT, autoSent: false, canSend: true } });
    renderBroken();

    fireEvent.click(await screen.findByRole('button', { name: 'Send report' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    expect(screen.queryByLabelText('Report contents')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send report' })).toBeInTheDocument();
    expect(calls.filter(([name]) => name === 'errorReport.send')).toHaveLength(0);
  });

  it('says when sending failed and sends the same report again on retry', async () => {
    const calls = installHost({ capture: { report: REPORT, autoSent: false, canSend: true }, sends: ['failed', 'sent'] });
    renderBroken();

    fireEvent.click(await screen.findByRole('button', { name: 'Send report' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Report sent. Thank you.')).toBeInTheDocument();
    const sent = calls.filter(([name]) => name === 'errorReport.send').map(([, args]) => args);
    expect(sent).toEqual([{ report: REPORT }, { report: REPORT }]);
  });

  it('only says so when the report already went out with the basic data on', async () => {
    installHost({ capture: { report: REPORT, autoSent: true, canSend: true } });
    renderBroken();

    expect(await screen.findByText('An error report was sent automatically.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send report' })).not.toBeInTheDocument();
  });

  it('still shows the error screen when the host cannot be reached', async () => {
    renderBroken();

    expect(await screen.findByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send report' })).not.toBeInTheDocument();
  });

  it('offers no report when this build cannot send one', async () => {
    const calls = installHost({ capture: { report: REPORT, autoSent: false, canSend: false } });
    renderBroken();

    await waitFor(() => expect(calls.some(([name]) => name === 'errorReport.capture')).toBe(true));
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send report' })).not.toBeInTheDocument();
  });
});

describe('the crash summary after a restart', () => {
  it('lets the person look at the report and send it', async () => {
    const calls = installHost({ pendingCrash: CRASH, sends: ['sent'] });
    render(<CrashReportNoticeHost />);

    fireEvent.click(await screen.findByRole('button', { name: 'Review report' }));
    expect(JSON.parse(screen.getByLabelText('Report contents').textContent ?? '')).toEqual(CRASH);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(screen.queryByRole('region', { name: 'Crash report' })).not.toBeInTheDocument());
    expect(calls).toContainEqual(['errorReport.send', { report: CRASH }]);
  });

  it('keeps the summary with a retry when sending failed', async () => {
    installHost({ pendingCrash: CRASH, sends: ['failed'] });
    render(<CrashReportNoticeHost />);

    fireEvent.click(await screen.findByRole('button', { name: 'Review report' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Crash report' })).toBeInTheDocument();
  });

  it('forgets the crash when dismissed', async () => {
    const calls = installHost({ pendingCrash: CRASH });
    render(<CrashReportNoticeHost />);

    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));

    await waitFor(() => expect(screen.queryByRole('region', { name: 'Crash report' })).not.toBeInTheDocument());
    expect(calls).toContainEqual(['errorReport.dismissCrash', undefined]);
    expect(calls.filter(([name]) => name === 'errorReport.send')).toHaveLength(0);
  });

  it('shows nothing when the last run ended cleanly', async () => {
    const calls = installHost({ pendingCrash: null });
    render(<CrashReportNoticeHost />);

    await waitFor(() => expect(calls.some(([name]) => name === 'errorReport.pendingCrash')).toBe(true));
    expect(screen.queryByRole('region', { name: 'Crash report' })).not.toBeInTheDocument();
  });
});

it('identifies a stopped agent without saying the entire app closed', () => {
  const report: ErrorReport = { ...CRASH, process: 'runner', errorType: 'RunnerGone' };
  function Review(): JSX.Element {
    return <CrashReportNotice report={report} sending={useReportSending(report)} onDismiss={cleanup} />;
  }
  render(<Review />);
  expect(screen.getByRole('region', { name: 'Crash report' })).toHaveTextContent('The agent stopped unexpectedly');
});

describe('failed chat send in the toast stack', () => {
  afterEach(() => dismissToast('chat-report-sent'));

  function showFailure(report: ErrorReport | null) {
    function Stack() {
      const [visible, setVisible] = useState(true);
      const lead = visible && (
        <SendFailureNotice notice={{ reason: 'disconnected', report }} onDismiss={() => setVisible(false)} />
      );
      return <ToastStack lead={lead} toasts={[]} onDismiss={() => setVisible(false)} />;
    }
    render(<Stack />);
  }

  it('shows plain language in the standard corner and dismisses without sending', () => {
    const calls = installHost({});
    showFailure(REPORT);
    const alert = screen.getByRole('alert');
    expect(alert.closest('.toast-stack')).toBeTruthy();
    expect(alert).toHaveClass('toast');
    expect(alert).toHaveTextContent('Message not sent');
    expect(alert).toHaveTextContent('Send an error report to Moxxy?');
    expect(alert).not.toHaveTextContent(/runner|Report a bug|TypeError/);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('opens the actual report for review, allows Back, and retries the same report', async () => {
    const calls = installHost({ sends: ['failed', 'sent'] });
    showFailure(REPORT);
    fireEvent.click(screen.getByRole('button', { name: 'Send report' }));
    expect(JSON.parse(screen.getByLabelText('Report contents').textContent ?? '')).toEqual(REPORT);
    fireEvent.click(screen.getByText('Back'));
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByText('Send report'));
    fireEvent.click(screen.getByText('Send'));
    fireEvent.click(await screen.findByText('Try again'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(getToasts()).toMatchObject([{ tone: 'success', title: 'Error report sent' }]);
    expect(calls).toEqual([['errorReport.send', { report: REPORT }], ['errorReport.send', { report: REPORT }]]);
  });

  it('does not offer an unavailable or automatic report', () => {
    showFailure(null);
    expect(screen.getByRole('button', { name: 'Dismiss' })).toBeVisible();
    expect(screen.queryByText(/report/i)).toBeNull();
  });
});
