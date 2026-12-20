import { views, type View } from '@moxxy/desktop-ipc-contract/telemetry';
import { symptoms, type Feedback } from '@moxxy/desktop-ipc-contract/error-report';
import { ReportPreview } from './ReportPreview';
import { useBugReport } from './useBugReport';

const labels = {
  unresponsive: 'The app stopped responding', broken: 'Something doesn’t work', error: 'I saw an error',
  slow: 'The app is slow', missing: 'Something is missing', other: 'Something else',
};

export function BugReporter({ area = 'chat', diagnostics = false }: { area?: View; diagnostics?: boolean }) {
  const form = useBugReport(area);
  if (!form.open) return <button type="button" className="btn-outline" onClick={form.start}>Report a bug</button>;
  if (form.sending.status === 'sent') return <span role="status">Thanks. Your report was sent.</span>;
  if (form.preview) return <ReportPreview report={form.preview} status={form.sending.status} onSend={form.sending.send} onBack={form.back} />;
  return (
    <div className="bug-report">
      <label>Where did it happen?
        <select value={form.input.area} onChange={e => form.change({ area: e.target.value as View })}>
          {views.map(v => <option key={v} value={v}>{v.toUpperCase() === 'MCP' ? 'MCP' : v[0]?.toUpperCase() + v.slice(1)}</option>)}
        </select>
      </label>
      <label>What happened?
        <select value={form.input.symptom} onChange={e => form.change({ symptom: e.target.value as Feedback['symptom'] })}>
          {symptoms.map(s => <option key={s} value={s}>{labels[s]}</option>)}
        </select>
      </label>
      <label>What were you trying to do? (optional)
        <textarea maxLength={500} rows={3} value={form.input.note ?? ''} onChange={e => form.change({ note: e.target.value })} />
      </label>
      <span>Leave out personal details, passwords and private content. Check the preview before sending.</span>
      {!diagnostics && <div>
        <button type="button" className="btn-outline" onClick={() => form.record(!form.recording)}>
          {form.recording ? 'Stop and clear actions' : 'Try to reproduce the problem'}
        </button>
        <p>{form.recording ? 'Recording for up to 5 minutes. Return here to review and send.' :
          'Keep up to 50 actions in memory for 5 minutes. No screenshots, typing or automatic sending.'}</p>
      </div>}
      {form.failed && <span role="alert">Reports are unavailable in this build or the desktop is disconnected.</span>}
      <div>
        <button type="button" className="btn-primary" onClick={form.review}>Review report</button>
        <button type="button" className="btn-outline" onClick={form.cancel}>Cancel</button>
      </div>
    </div>
  );
}
