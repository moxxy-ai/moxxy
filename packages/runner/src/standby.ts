import type { Readable } from 'node:stream';
import { z } from 'zod/v3';

/**
 * `moxxy standby`: a process that has loaded what a chat needs and waits to be
 * told which chat it is. The host that started it sends one
 * {@link StandbyAssignment} on its stdin, and it goes on as `moxxy serve`. Its
 * own command rather than a flag of `serve`: an older CLI refuses an unknown
 * command, but would ignore the flag and open a chat of its own.
 */
export const STANDBY_COMMAND = 'standby';

/** The standby process ends with this code when the code it loaded has changed on
 *  disk since. The host then starts the chat normally. */
export const STANDBY_OUTDATED_EXIT_CODE = 75;

/** What makes one chat process different from another. */
const standbyAssignmentSchema = z
  .object({
    cwd: z.string().min(1).nullable(),
    env: z
      .object({ MOXXY_RUNNER_SOCKET: z.string().min(1), MOXXY_SESSION_ID: z.string().min(1).optional() })
      .strict(),
  })
  .strict();

export type StandbyAssignment = z.infer<typeof standbyAssignmentSchema>;

export function encodeStandbyAssignment(assignment: StandbyAssignment): string {
  return `${JSON.stringify(assignment)}\n`;
}

/** The first line of `input`, or null when the host went away without sending one. */
export function readStandbyAssignment(input: Readable): Promise<StandbyAssignment | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const settle = (finish: () => void): void => {
      input.off('data', onData).off('end', onGone).off('close', onGone);
      finish();
    };
    const onGone = (): void => settle(() => resolve(null));
    const onData = (chunk: Buffer | string): void => {
      const bytes = Buffer.from(chunk);
      const end = bytes.indexOf('\n');
      chunks.push(end === -1 ? bytes : bytes.subarray(0, end));
      if (end === -1) return;
      settle(() => {
        try {
          resolve(standbyAssignmentSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    };
    input.on('data', onData).on('end', onGone).on('close', onGone);
    // Stays on for good: a pipe that breaks later must not end a running chat.
    input.on('error', onGone);
  });
}
