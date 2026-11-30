import { useEffect, useState } from 'react';

function useHistoryNotice(loading: boolean): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (loading === visible) return;
    // A short pause between consecutive reads belongs to the same announcement.
    const timer = window.setTimeout(() => setVisible(loading), loading ? 150 : 120);
    return () => window.clearTimeout(timer);
  }, [loading, visible]);
  return visible;
}

export function HistoryLoadStatus({ loading }: { readonly loading: boolean }): JSX.Element | null {
  const visible = useHistoryNotice(loading);
  if (!visible) return null;
  return <div className="transcript__history-status" role="status">
    <div className="setup-progress" data-indeterminate="true" aria-hidden="true">
      <div className="setup-progress__fill" />
    </div>
    Loading earlier messages…
  </div>;
}
