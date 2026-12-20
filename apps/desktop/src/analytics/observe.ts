import { useEffect, useRef } from 'react';
import { views, type Observation, type View } from '@moxxy/desktop-ipc-contract/telemetry';
import { hostCall } from '../error-reports/hostCall';
import { usePrivacyChoices } from './usePrivacyChoices';

export function observe(signal: Observation): void {
  void hostCall(host => host.invoke('telemetry.observe', signal));
}

export function intentional(trusted: boolean, focused: boolean, visibility: DocumentVisibilityState): boolean {
  return trusted && focused && visibility === 'visible';
}

export function visibleSection(parent: View, tab?: string | null): View {
  return views.find(v => v === tab) ?? parent;
}

export function useDesktopActivity() {
  const choices = usePrivacyChoices();
  const measured = useRef(false);
  useEffect(() => {
    if (!choices?.basicAnalytics) return;
    let last = -Infinity;
    function interact(event: Event) {
      if (!intentional(event.isTrusted, document.hasFocus(), document.visibilityState)) return;
      const now = performance.now();
      if (now - last < 5000) return;
      last = now;
      observe({ kind:'activity' });
    }
    function idle() {
      if (!Number.isFinite(last)) return;
      last = -Infinity;
      observe({ kind:'idle' });
    }
    const inputs = ['keydown', 'pointerdown', 'wheel'];
    for (const type of inputs) window.addEventListener(type, interact, { capture:true, passive:true });
    window.addEventListener('blur', idle);
    document.addEventListener('visibilitychange', idle);
    return () => {
      for (const type of inputs) window.removeEventListener(type, interact, true);
      window.removeEventListener('blur', idle);
      document.removeEventListener('visibilitychange', idle);
      idle();
    };
  }, [choices?.basicAnalytics]);

  useEffect(() => {
    if (!choices) return;
    if (!measured.current && choices.featureUsage) observe({ kind:'startup', durationMs: Math.round(performance.now()) });
    measured.current = true;
    if (!choices.featureUsage || typeof PerformanceObserver === 'undefined'
      || !PerformanceObserver.supportedEntryTypes.includes('longtask')) return;
    const observer = new PerformanceObserver(entries => {
      for (const entry of entries.getEntries()) observe({ kind:'long_task', durationMs:Math.round(entry.duration) });
    });
    observer.observe({entryTypes:['longtask']});
    return () => observer.disconnect();
  }, [choices]);

  useEffect(() => {
    function report(error: unknown) {
      if (!(error instanceof Error) || error.name === 'AbortError') return;
      const stack = error.stack?.slice(0, 20000);
      void hostCall(host => host.invoke('errorReport.capture', {
        process:'renderer', error:{ name:'Error', code:'RENDERER_UNHANDLED', ...(stack ? {stack} : {}) },
      }));
    }
    const onError = (event: ErrorEvent) => report(event.error);
    const onRejection = (event: PromiseRejectionEvent) => report(event.reason);
    if (!choices?.errorDiagnostics) return;
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, [choices?.errorDiagnostics]);
}

export function useShellTelemetry(view: View, pane: string | null, count: number, active: boolean, connected: boolean) {
  const section = visibleSection(view, pane);
  const previous = useRef<View | null>(null);
  useEffect(() => {
    if (previous.current === section) return;
    if (view === 'automations' && !['workflows','schedules','webhooks'].includes(previous.current ?? '')) {
      observe({ kind:'action', action:'automation_open', outcome:'success' });
    }
    previous.current = section;
    observe({ kind:'view', view:section });
  }, [section, view]);
  useEffect(() => {
    observe({ kind:'state', workspaceCount:Math.min(count,10000), hasWorkspace:active, connected });
  }, [count, active, connected]);
}

export function useSetupTelemetry(step: string | null, enabled: boolean) {
  const begun = useRef(false);
  useEffect(() => {
    observe({ kind:'view', view:'onboarding' });
  }, []);
  useEffect(() => {
    if (!enabled) return;
    if (!begun.current) observe({kind:'setup',step:'begin'});
    begun.current = true;
    if (step === 'node' || step === 'cli' || step === 'start') observe({ kind:'setup', step });
  }, [step, enabled]);
}

export function useChatSignal(field: 'stream' | 'composer', value: boolean) {
  useEffect(() => {
    const signal = (on: boolean) => observe(field === 'stream' ? {kind:'stream', streaming:on} : {kind:'composer',hasAttachments:on});
    signal(value);
    return () => { if (value) signal(false); };
  }, [field, value]);
}

export function usePaletteTelemetry() {
  useEffect(() => { observe({kind:'action', action:'palette_open', outcome:'success'}); }, []);
  return (category: 'command' | 'place') => observe({kind:'action', action:'palette_select', category, outcome:'success'});
}

export function useConfigurationStart(action: 'workflow_configure' | 'schedule_configure', editing: boolean) {
  useEffect(() => {
    if (editing) observe({ kind:'action', action, outcome:'started' });
  }, [action, editing]);
}
