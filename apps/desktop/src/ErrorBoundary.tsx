import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorReportSection } from './error-reports/ErrorReportSection';

interface Props {
  readonly children: ReactNode;
}
interface State {
  readonly error: Error | null;
  readonly componentStack: string | null;
}

/**
 * Top-level renderer error boundary. Without one, any uncaught error during
 * render makes React 18 unmount the whole tree — leaving a blank white window
 * with nothing on screen and (in a packaged build) nothing the user can see.
 *
 * This renders the error inline instead, with a Reload button, and logs it to
 * the console (which `electron/main` forwards to its log file). It also offers
 * an error report — without the message shown here — that the person sees in
 * full before sending. Styled with
 * plain inline styles so it works even if the app stylesheet failed to load.
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null, componentStack: null };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    this.setState({ componentStack: info.componentStack ?? null });
    // A blank screen with nothing logged is the worst failure mode — make
    // it loud. electron/main mirrors renderer console errors to its log.
    console.error('[moxxy-desktop] renderer crashed:', error, info.componentStack);
  }

  override render(): ReactNode {
    const { error, componentStack } = this.state;
    if (!error) return this.props.children;

    return (
      <div
        role="alert"
        style={{
          position: 'fixed',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
          padding: '48px 40px',
          overflow: 'auto',
          // Theme vars with literal fallbacks: the boundary must still
          // render legibly if the app stylesheet itself failed to load.
          background: 'var(--color-main-bg, rgb(252, 252, 255))',
          color: 'var(--color-text, #0b0d12)',
          fontFamily: "'Inter', -apple-system, system-ui, sans-serif",
        }}
      >
        <div style={{ fontSize: 'var(--type-section)', fontWeight: 700 }}>MoxxyAI Workspaces hit an error</div>
        <div style={{ fontSize: 'var(--type-ui)', color: 'var(--color-text-muted, #55596b)' }}>
          The app failed to render. You can reload, or send a report to help fix it.
        </div>
        <pre
          style={{
            margin: 0,
            padding: 16,
            borderRadius: 'var(--radius-block)',
            background: '#0b0d12',
            color: '#e2e8f0',
            fontSize: 'var(--type-row)',
            lineHeight: 1.5,
            fontFamily: "'JetBrains Mono', ui-monospace, monospace",
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            maxHeight: '50vh',
            overflow: 'auto',
          }}
        >
          {error.message}
          {error.stack ? `\n\n${error.stack}` : ''}
          {componentStack ? `\n\nComponent stack:${componentStack}` : ''}
        </pre>
        <div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              height: 40,
              padding: '0 20px',
              borderRadius: 'var(--radius-block)',
              border: 'none',
              background: 'var(--color-action, #d62a00)',
              color: 'var(--color-on-action, #fff)',
              fontWeight: 600,
              fontSize: 'var(--type-ui)',
              cursor: 'pointer',
            }}
          >
            Reload
          </button>
        </div>
        <ErrorReportSection error={error} />
      </div>
    );
  }
}
