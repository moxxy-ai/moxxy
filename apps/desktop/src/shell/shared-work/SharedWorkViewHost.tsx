import { SharedWorkView } from './SharedWorkView';
import { useSharedWorkViewDeskId } from './shared-work-view';
import { useSharedWorkView } from './useSharedWorkView';

/** Shows the Shared work view whenever one is asked for. Mounted once at the app root. */
export function SharedWorkViewHost(): JSX.Element | null {
  const deskId = useSharedWorkViewDeskId();
  return deskId ? <OpenSharedWorkView deskId={deskId} /> : null;
}

function OpenSharedWorkView({ deskId }: { readonly deskId: string }): JSX.Element {
  return <SharedWorkView model={useSharedWorkView(deskId)} />;
}
