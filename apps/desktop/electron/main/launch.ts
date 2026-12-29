/**
 * The order of a launch. The window and the first chat's runner each take
 * seconds on a slower computer, so they start side by side: the chat is ready
 * that much sooner after the window shows it. Two things do have an order: a
 * runner inherits the browser bridge's address, so the bridge comes first, and
 * the channels need the plugins the first runner's preparation puts in place.
 */
export interface LaunchSteps {
  /** Runners started from here on inherit the address. Never rejects for an
   *  unavailable bridge: the browser tools have a fallback of their own. */
  readonly publishBrowserBridge: () => Promise<void>;
  readonly openWindow: () => Promise<void>;
  readonly startFirstRunner: () => Promise<void>;
  /** The channels set to run with the app. */
  readonly startChannels: () => Promise<unknown>;
  /** False while the installed app is behind: the window shows the installer only. */
  readonly startsAgents?: boolean;
}

/** Done when the window is up. The runner and the channels go on by themselves;
 *  neither failing keeps the window from opening. */
export async function launch(steps: LaunchSteps): Promise<void> {
  await steps.publishBrowserBridge();
  const window = steps.openWindow();
  if (steps.startsAgents !== false) void startAgents(steps);
  await window;
}

async function startAgents(steps: LaunchSteps): Promise<void> {
  try {
    await steps.startFirstRunner();
  } catch (err) {
    console.error('[moxxy] initial runner startup failed:', err);
  }
  try {
    await steps.startChannels();
  } catch (err) {
    console.error('[moxxy] channel autostart failed:', err);
  }
}
