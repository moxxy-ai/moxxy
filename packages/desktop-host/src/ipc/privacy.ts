/**
 * privacy.* — the person's analytics choices (Settings → Analytics, onboarding and the
 * first-run notice). The rules live in `../telemetry/privacy`.
 */

import { answerPrivacyNotice, readPrivacyChoices, updatePrivacy } from '../telemetry/privacy';
import { observe } from '../telemetry/observe';
import { handle } from './shared';

export function registerPrivacyHandlers(): void {
  handle('telemetry.observe', observe);
  handle('privacy.read', async () => readPrivacyChoices());
  handle('privacy.update', (change) => updatePrivacy(change));
  handle('privacy.answerNotice', (answer) => answerPrivacyNotice(answer));
}
