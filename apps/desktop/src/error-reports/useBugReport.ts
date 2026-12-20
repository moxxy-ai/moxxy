import { useEffect, useState } from 'react';
import type { ErrorReport } from '@moxxy/desktop-ipc-contract';
import type { Feedback } from '@moxxy/desktop-ipc-contract/error-report';
import { hostCall } from './hostCall';
import { useReportSending } from './useReportSending';

// The settings panel unmounts while the person reproduces the problem.
let until = 0;
let requested: Feedback['area'] | null = null;
const requests = new Set<() => void>();

export function requestBugReport(area: Feedback['area']): void {
  requested = area;
  for (const receive of requests) receive();
}

export function useBugReport(area: Feedback['area']) {
  const [open, setOpen] = useState(false);
  const [input, set] = useState<Feedback>({ area, symptom: 'broken' });
  const [preview, show] = useState<ErrorReport | null>(null);
  const [failed, fail] = useState(false);
  const [expires, update] = useState(until);
  useEffect(() => {
    if (area !== 'analytics') return;
    function receive() {
      if (!requested) return;
      const chosen = requested;
      requested = null;
      setOpen(true);
      set(current => ({ ...current, area: chosen }));
    }
    requests.add(receive);
    receive();
    return () => { requests.delete(receive); };
  }, [area]);
  const sending = useReportSending(preview, () => { until = 0; update(0); set({area,symptom:'broken'}); show(null); });
  useEffect(() => {
    if (!expires) return;
    const timer = setTimeout(() => { until = 0; update(0); show(null); }, Math.max(0, expires - Date.now()));
    return () => clearTimeout(timer);
  }, [expires]);
  async function record(enabled: boolean) {
    const result = await hostCall(host => host.invoke('errorReport.record', { enabled }));
    fail(result === undefined || (enabled && !result));
    until = result ?? 0;
    update(until);
    show(null);
  }
  async function review() {
    const report = await hostCall(host => host.invoke('errorReport.preview', input));
    fail(!report);
    show(report ?? null);
  }
  function cancel() {
    if (expires) void record(false);
    setOpen(false);
    set({ area, symptom: 'broken' });
    fail(false);
  }
  return { open, start: () => setOpen(true), input, change: (patch: Partial<Feedback>) => set({ ...input, ...patch }),
    preview, failed, recording: expires > Date.now(), record, review, back: () => show(null), cancel, sending };
}
