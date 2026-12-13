import type { SharedWorkDisplay } from '@moxxy/sdk/tool-display';
import { SharedWorkCard } from './SharedWorkCard';
import { useSharedWorkCard } from './useSharedWorkCard';

/** The card of the shared work a `share_work` call started. */
export function SharedWorkBlock({ display }: { readonly display: SharedWorkDisplay }): JSX.Element {
  return <SharedWorkCard card={useSharedWorkCard(display)} />;
}
