import type { PrivacyChange } from '@moxxy/desktop-ipc-contract';

export interface AnalyticsSwitches {
  readonly basic: boolean;
  readonly features: boolean;
}

/**
 * The switches after a change from Settings → Analytics. Feature usage only ever
 * runs on top of basic analytics: it cannot be turned on while basic analytics
 * is off, and turning basic analytics off turns it off too.
 */
export function applyPrivacyChange(current: AnalyticsSwitches, change: PrivacyChange): AnalyticsSwitches {
  const basic = change.basicAnalytics ?? current.basic;
  const features = basic && (change.featureUsage ?? current.features);
  return { basic, features };
}
