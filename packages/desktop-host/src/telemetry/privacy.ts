/**
 * The person's analytics choices, kept in the desktop prefs. The host owns
 * them: it applies the rules between the analytics switches and starts or ends the
 * local measurement period when the essential data changes.
 */

import {
  PRIVACY_NOTICE_VERSION,
  type DesktopPrefs,
  type PrivacyChange,
  type PrivacyChoices,
  type PrivacyNoticeAnswer,
} from '@moxxy/desktop-ipc-contract';
import { createMutex } from '@moxxy/sdk';
import { readPrefs, updatePrefs } from '../prefs';
import { endAnalyticsPeriod, startAnalyticsPeriod, stopFeatureUsage } from './analytics';
import { dismissPendingCrash, resetDiagnostics, setRecording } from './error-reports';
import { applyPrivacyChange } from './privacy-rules';

/** One change at a time, so two quick clicks cannot leave the period half made. */
const changeMutex = createMutex();

function choicesFrom(prefs: DesktopPrefs): PrivacyChoices {
  return {
    basicAnalytics: prefs.analyticsBasic === true,
    featureUsage: prefs.analyticsBasic === true && prefs.analyticsFeatures === true,
    errorDiagnostics: prefs.errorDiagnostics,
    noticeAnswered: prefs.privacyNoticeVersion === PRIVACY_NOTICE_VERSION,
  };
}

export function readPrivacyChoices(): PrivacyChoices {
  return choicesFrom(readPrefs());
}

async function apply(change: PrivacyChange, extra: Partial<DesktopPrefs> = {}): Promise<PrivacyChoices> {
  const before = readPrivacyChoices();
  const next = applyPrivacyChange({ basic: before.basicAnalytics, features: before.featureUsage }, change);
  // The prefs first: the recorder reads them before it counts or sends anything.
  const prefs = await updatePrefs({
    ...extra, analyticsBasic: next.basic, analyticsFeatures: next.features,
    errorDiagnostics: change.errorDiagnostics ?? before.errorDiagnostics,
  });
  if (!before.errorDiagnostics && prefs.errorDiagnostics) setRecording(false);
  if (before.errorDiagnostics && !prefs.errorDiagnostics) {
    resetDiagnostics();
    await dismissPendingCrash();
  }
  if (next.basic && !before.basicAnalytics) await startAnalyticsPeriod();
  else if (!next.basic) await endAnalyticsPeriod();
  else if (before.featureUsage && !next.features) await stopFeatureUsage();
  return choicesFrom(prefs);
}

/** A choice made in Settings also answers the one-time notice: it is not asked again. */
export function updatePrivacy(change: PrivacyChange): Promise<PrivacyChoices> {
  return changeMutex.run(() => apply(change, { privacyNoticeVersion: PRIVACY_NOTICE_VERSION }));
}

export function answerPrivacyNotice(answer: PrivacyNoticeAnswer): Promise<PrivacyChoices> {
  return changeMutex.run(() =>
    apply(answer, { privacyNoticeVersion: PRIVACY_NOTICE_VERSION }),
  );
}
