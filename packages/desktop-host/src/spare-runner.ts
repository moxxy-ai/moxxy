/**
 * One chat process prepared ahead: the code is loaded, the chat is not chosen
 * yet. The next chat takes it instead of starting a process from nothing.
 *
 * It only ever saves time. With no spare at hand, or one that no longer fits,
 * the chat starts the normal way.
 */
import { spawn, type ChildProcess } from 'node:child_process';

import { encodeStandbyAssignment } from '@moxxy/runner';

import { augmentedPaths, resolveMoxxyCli, type CliInvocation } from './cli-resolver';
import { isRunning, terminateChild } from './child-process';
import { standbyLaunch, type RunnerIdentity } from './runner-process';

/** Lets the chat that has just opened settle first. */
const PREPARE_DELAY_MS = 1_000;

interface Spare {
  readonly child: ChildProcess;
  /** How it was started; a chat that would start differently now cannot use it. */
  readonly launch: string;
}

export class SpareRunner {
  private spare: Spare | null = null;
  private timer: NodeJS.Timeout | null = null;
  /** Stopped with the app, or this CLI cannot wait for a chat. */
  private off = false;
  private readonly delayMs: number;

  constructor(options: { readonly delayMs?: number } = {}) {
    this.delayMs = options.delayMs ?? PREPARE_DELAY_MS;
  }

  /** Have one ready soon. Does nothing while there is one, or one is on its way. */
  prepare(): void {
    if (this.off || this.spare || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.start();
    }, this.delayMs);
    this.timer.unref();
  }

  /** The spare as the process of the given chat, or null when the chat must start its own. */
  take(cli: CliInvocation, identity: RunnerIdentity): ChildProcess | null {
    const spare = this.spare;
    if (!spare) return null;
    this.spare = null;
    if (!isRunning(spare.child) || spare.launch !== JSON.stringify(standbyLaunch(cli))) {
      void terminateChild(spare.child);
      return null;
    }
    spare.child.stdin?.end(encodeStandbyAssignment(identity));
    return spare.child;
  }

  async stop(): Promise<void> {
    this.off = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const child = this.spare?.child;
    this.spare = null;
    if (child) await terminateChild(child);
  }

  private start(): void {
    const cli = resolveMoxxyCli({ extraPaths: augmentedPaths() });
    if (!cli) return;
    const launch = standbyLaunch(cli);
    const child = spawn(launch.command, launch.args, launch.options);
    // One that ends before a chat took it would only end again.
    const onEnd = (): void => {
      if (this.spare?.child !== child) return;
      this.off = true;
      this.spare = null;
    };
    child.on('exit', onEnd);
    // A start that fails reports 'error' and no exit.
    child.on('error', onEnd);
    // Writing to a process that has just ended must not crash the app.
    child.stdin?.on('error', () => undefined);
    this.spare = { child, launch: JSON.stringify(launch) };
  }
}
