/**
 * Desktop-app preferences (separate from the runner's ~/.moxxy/config.yaml
 * manifest). Stores anything that's purely about the desktop's local UI state:
 * whether the user has finished onboarding, which Clerk user they were last
 * signed in as, ui prefs, etc.
 *
 * Crash-atomic write via the framework's writeFileAtomic (unique temp +
 * rename) so a crashed save can't corrupt the file. Lives under
 * ~/.moxxy/desktop/prefs.json next to desks.json.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createMutex } from '@moxxy/sdk';
import { moxxyHome, writeFileAtomic } from '@moxxy/sdk/server';
import { PRIVACY_NOTICE_VERSION, type DesktopPrefs } from '@moxxy/desktop-ipc-contract';

const DEFAULTS: DesktopPrefs = {
  onboardingComplete: false,
  clerkUserId: null,
  clerkDisplayName: null,
  signedInAt: null,
  theme: 'system',
  voiceEngine: 'local',
  replySound: true,
  systemNotifications: true,
  inAppToasts: true,
  focusMiniTextSize: null,
  channelRunModes: {},
  dismissedAgentUpdates: {},
  analyticsBasic: false,
  errorDiagnostics: false,
  analyticsFeatures: false,
  privacyNoticeVersion: null,
  version: 1,
};

function prefsPath(): string {
  // moxxyHome() honors $MOXXY_HOME so desktop prefs relocate with the rest of
  // the moxxy state instead of stranding under a stale ~/.moxxy.
  return path.join(moxxyHome(), 'desktop', 'prefs.json');
}

/** Serializes update read-merge-write cycles. The read+write are split by an
 *  await (writeFileAtomic), so two concurrent prefs.update calls could
 *  otherwise both read the same snapshot and the second would clobber the
 *  first; the lock makes the second see the first's merged result. */
const writeMutex = createMutex();

export function readPrefs(): DesktopPrefs {
  try {
    const body = readFileSync(prefsPath(), 'utf8');
    const parsed = JSON.parse(body) as Partial<DesktopPrefs>;
    if (parsed && typeof parsed === 'object') {
      const current = parsed.privacyNoticeVersion === PRIVACY_NOTICE_VERSION;
      return {
        ...DEFAULTS, ...parsed, version: 1,
        analyticsBasic: current && parsed.analyticsBasic === true,
        analyticsFeatures: current && parsed.analyticsBasic === true && parsed.analyticsFeatures === true,
        errorDiagnostics: current && parsed.errorDiagnostics === true,
      };
    }
  } catch {
    /* missing or malformed → defaults */
  }
  return { ...DEFAULTS };
}

async function writePrefs(next: DesktopPrefs): Promise<void> {
  await writeFileAtomic(prefsPath(), JSON.stringify(next, null, 2));
}

export function updatePrefs(patch: Partial<DesktopPrefs>): Promise<DesktopPrefs> {
  return writeMutex.run(async () => {
    const current = readPrefs();
    const next = { ...current, ...patch, version: 1 as const };
    await writePrefs(next);
    return next;
  });
}
