// ---------- Privacy: the person's analytics choices ------------------------

/**
 * Bumped when the analytics question (onboarding step or in-app notice) says something new, so it is
 * shown again to everyone who answered an older one. 1 is the notice the
 * analytics shipped with.
 */
export const PRIVACY_NOTICE_VERSION = 1;

/** What the person chose about analytics. Both are off until they turn them on. */
export interface PrivacyChoices {
  /** The essential data: first launch, active days, completed tasks and
   *  automatic crash reports. */
  readonly basicAnalytics: boolean;
  /** Optional: which approved features are used. Needs `basicAnalytics`. */
  readonly featureUsage: boolean;
  /** The analytics notice of {@link PRIVACY_NOTICE_VERSION} has been answered. */
  readonly noticeAnswered: boolean;
}

/** A change from Settings → Analytics. The host applies the rules between the two. */
export interface PrivacyChange {
  readonly basicAnalytics?: boolean;
  readonly featureUsage?: boolean;
}

/** The answer to the analytics question: turn the essential data on, or continue without. */
export interface PrivacyNoticeAnswer {
  readonly basicAnalytics: boolean;
}
