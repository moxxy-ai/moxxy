import { randomBytes } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineSurface, defineTool, waitFor, z, type SurfaceInstance } from '@moxxy/sdk';
import { createTerminalProcess, type PromptSignal, type TerminalProcess } from './pty.js';

/**
 * Shared terminal processes, keyed by cwd. The surface and the `terminal` tool
 * resolve the SAME process for a cwd, so a command the agent runs appears in the
 * pane the user is watching (and vice-versa). A dead process is replaced on the
 * next request.
 */
const shared = new Map<string, TerminalProcess>();
/**
 * In-flight creates, keyed by cwd. Memoizing the PROMISE (not the resolved
 * process) closes a create race: `createTerminalProcess` awaits, so two
 * concurrent callers for the same cwd would both miss `shared`, both spawn a
 * shell, and the second `set` would orphan the first PTY. By recording the
 * promise synchronously before awaiting, the second caller reuses the first's
 * in-flight create instead of spawning a duplicate.
 */
const pending = new Map<string, Promise<TerminalProcess>>();
/**
 * Monotonic shutdown generation, bumped by every `closeAllTerminals`. A create
 * captures the epoch when it STARTS; if a shutdown happened since (the epoch
 * advanced), its continuation self-disposes — the kill loop already ran and
 * cleared `shared`, so storing that freshly-spawned shell would strand a live
 * PTY/child past session teardown (the onShutdown hook already fired).
 *
 * A counter, not a boolean, on purpose: a new session reusing this module
 * singleton calls `getSharedTerminal` again, which must re-arm so the NEW
 * create is retained. A boolean reset on every call would ALSO resurrect a
 * STALE pre-shutdown create that resolves after the re-arm, double-spawning and
 * orphaning a shell. Comparing the create's captured epoch to the live one
 * disposes only the creates that actually straddle a shutdown, regardless of
 * later re-arms.
 */
let epoch = 0;

export async function getSharedTerminal(
  cwd: string,
  create: (cwd: string) => Promise<TerminalProcess> = createTerminalProcess,
): Promise<TerminalProcess> {
  const existing = shared.get(cwd);
  if (existing && existing.alive) return existing;
  const inFlight = pending.get(cwd);
  if (inFlight) return inFlight;
  // Capture the epoch this create belongs to. If a shutdown bumps `epoch` while
  // we await, the continuation sees the mismatch and disposes the orphan.
  const startedEpoch = epoch;
  const promise = (async () => {
    const proc = await create(cwd);
    // A shutdown landed while this create was in flight (epoch advanced) — the
    // kill loop already ran and cleared `shared`, so dispose this orphan
    // immediately instead of storing a shell nothing will ever kill.
    if (epoch !== startedEpoch) {
      proc.kill();
      return proc;
    }
    shared.set(cwd, proc);
    proc.onExit(() => {
      if (shared.get(cwd) === proc) shared.delete(cwd);
    });
    return proc;
  })().finally(() => {
    // Clear the in-flight slot only once this create settles, AND only if it's
    // still ours — a shutdown + re-arm may have replaced the slot with a newer
    // create for the same cwd, which we must not clobber.
    if (pending.get(cwd) === promise) pending.delete(cwd);
  });
  pending.set(cwd, promise);
  return promise;
}

/** Shells the person or the agent typed into. Any other has only shown its prompt. */
const typedInto = new WeakSet<TerminalProcess>();

/** Whether a shell runs that something may have been started in. Closing the pane leaves it running. */
export function anyTerminalInUse(): boolean {
  return [...shared.values()].some((proc) => proc.alive && typedInto.has(proc));
}

/** Dispose every shared terminal (plugin shutdown / session close). */
export function closeAllTerminals(): void {
  // Bump the epoch FIRST so any create that resolves after this point sees the
  // mismatch and self-kills (see getSharedTerminal). `pending.clear()` alone is
  // insufficient — the promise body still runs to completion and would
  // otherwise store the proc.
  epoch += 1;
  for (const proc of shared.values()) proc.kill();
  shared.clear();
  pending.clear();
}

/** A terminal dimension (cols/rows) is usable only if it's a finite, positive
 *  number. Rejects NaN/Infinity/0/negatives/floats-with-no-magnitude before
 *  they reach the PTY, where they'd throw or be silently coerced. */
function isValidDimension(n: number | undefined): boolean {
  return typeof n === 'number' && Number.isFinite(n) && n >= 1;
}

// --- Surface ----------------------------------------------------------------

/** The `terminal` surface: streams the shared PTY's output and feeds a viewer's
 *  keystrokes / resizes back into it. */
export function buildTerminalSurface() {
  return defineSurface({
    kind: 'terminal',
    description: 'An embedded shell the user and the agent share.',
    open: async (ctx): Promise<SurfaceInstance> => {
      const proc = await getSharedTerminal(ctx.cwd);
      const dataSubs = new Set<(payload: unknown) => void>();
      const emit = (payload: unknown): void => {
        for (const cb of dataSubs) {
          try {
            cb(payload);
          } catch {
            /* a bad viewer must not break the stream (matches pty.ts emitData) */
          }
        }
      };
      const unsubData = proc.onData((data) => emit({ type: 'data', data }));
      const unsubExit = proc.onExit((code) => emit({ type: 'exit', code }));
      // Honest degraded state: without a real PTY the pane can't function as an
      // interactive terminal (no echo, a viewer's Enter never reaches the shell).
      // Tell the viewer rather than presenting a box that silently ignores input.
      if (proc.backend === 'pipe') {
        emit({
          type: 'status',
          text: proc.ptyError
            ? `Terminal unavailable: the PTY backend failed to start (${proc.ptyError}).`
            : 'Terminal unavailable: a real PTY backend (node-pty) is not available.',
        });
      }
      return {
        id: 'terminal',
        kind: 'terminal',
        onData: (cb) => {
          dataSubs.add(cb);
          return () => dataSubs.delete(cb);
        },
        snapshot: () => ({
          type: 'snapshot',
          data: proc.scrollback(),
          backend: proc.backend,
          ptyError: proc.ptyError,
        }),
        input: (msg) => {
          if (msg.type === 'data' && typeof msg.data === 'string') {
            typedInto.add(proc);
            proc.write(msg.data);
          } else {
            // A viewer/relay sending a wrong-shaped message (field rename,
            // numeric data, protocol skew) gets the keystroke silently dropped.
            // Log it so the "terminal ignores my input" symptom is diagnosable.
            const logger = ctx.logger;
            if (logger) logger.debug?.('terminal surface dropped unrecognized input', { type: msg.type });
          }
        },
        resize: (size) => {
          // Validate before touching the PTY: a viewer/relay may send NaN,
          // Infinity, floats, negatives, or 0 (SurfaceSize.cols/rows are bare
          // `number`s — anything decoded off the wire). `resize` in pty.ts also
          // clamps, but reject obviously-bad shapes here with a diagnostic so a
          // dropped resize is traceable rather than a silent no-op.
          if (isValidDimension(size.cols) && isValidDimension(size.rows)) {
            proc.resize(size.cols as number, size.rows as number);
          } else {
            const logger = ctx.logger;
            if (logger) logger.debug?.('terminal surface dropped malformed resize', { size });
          }
        },
        close: () => {
          // Detach this viewer; the underlying shared process stays alive for
          // the agent's tool and any other viewer (closed on session teardown).
          unsubData();
          unsubExit();
        },
      };
    },
  });
}

// --- Tool -------------------------------------------------------------------

const terminalInputSchema = z.object({
  command: z
    .string()
    .min(1)
    .max(10_000)
    .describe('A shell command to run in the user-visible terminal.'),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .max(600_000)
    .optional()
    .describe('Max time to wait for the command to finish (default 30s).'),
});

/**
 * The `terminal` tool runs a command in the SHARED terminal the user sees and
 * reads its output until the shell is back at its prompt. zsh and bash report
 * that themselves (shell-hooks.ts); any other shell is typed a unique sentinel
 * that echoes the exit code. The command and its output stay visible to the
 * user, who can take over at any time.
 */
export function buildTerminalTool() {
  return defineTool({
    name: 'terminal',
    icon: 'terminal',
    description:
      'Run a shell command in the user-visible terminal and return its output. ' +
      'The terminal is SHARED with the user — they see what you run and can take over. ' +
      'Use this to run applications or commands for the user (builds, scripts, CLIs). ' +
      'For long-running/interactive programs, expect partial output up to the timeout.',
    inputSchema: terminalInputSchema,
    // Bash-class honest caps: this drives a real shell (node-pty), so the
    // command can touch anything the user could. The shared shell deliberately
    // inherits the FULL runner env (see the SECURITY note in pty.ts); the env
    // list below is the shell-relevant subset an enforcing isolator should
    // provide when it re-spawns under a constrained env.
    isolation: {
      capabilities: {
        subprocess: true,
        fs: { read: ['$cwd/**', '/tmp/**'], write: ['$cwd/**', '/tmp/**'] },
        net: { mode: 'any' },
        env: ['PATH', 'HOME', 'USER', 'SHELL', 'COMSPEC', 'LANG', 'LC_ALL', 'TERM'],
        timeMs: 600_000,
      },
    },
    handler: async (input, ctx) => {
      const proc = await getSharedTerminal(ctx.cwd ?? process.cwd());
      typedInto.add(proc);
      const timeoutMs = input.timeoutMs ?? 30_000;
      // Honor the turn's abort signal: when the loop/user cancels the turn, the
      // command must stop waiting PROMPTLY rather than blocking the tool slot for
      // up to the full timeout (600s) on a session that's already being torn down.
      // We do NOT kill the shared shell (it's user-facing and may host other work)
      // — we just stop awaiting its sentinel.
      return runCommand(proc, input.command, makeMarker(), timeoutMs, ctx.signal);
    },
  });
}

/**
 * A high-entropy, unpredictable completion marker. The exit code is detected by
 * matching `<marker> <digits>` on its own line; a time+counter marker was
 * predictable, so untrusted command output (a printed file, a remote response)
 * could deliberately emit `<predicted-marker> <chosen-exit>` to spoof an
 * attacker-chosen exit status and truncate the output. 64 bits of randomness
 * makes that practically impossible to reproduce.
 */
function makeMarker(): string {
  return `__MOXXY_DONE_${randomBytes(8).toString('hex')}__`;
}

/**
 * Cap the per-command accumulator. The shared scrollback in pty.ts is bounded,
 * but THIS accumulator is per-call: a command that floods output before its
 * sentinel arrives (`cat huge.log`, `yes`, a `tail -f` that never returns until
 * the 600s timeout) would otherwise grow `acc` unbounded → OOM the runner. The
 * sentinel is always at the END of the stream, so retaining only the tail keeps
 * detection correct while making memory O(cap) instead of O(total output).
 */
const MAX_ACC = 1_000_000;

/**
 * Per-shared-process command serialization. The surface and the tool share ONE
 * shell per cwd; runCommand writes `command` + a sentinel `printf` and reads the
 * merged stream until ITS sentinel appears. With no serialization, two
 * concurrent tool calls (parallel tool calls are normal) — or a tool call
 * overlapping a user typing in the pane — would interleave their command +
 * sentinel writes into one line-oriented shell, scrambling output and letting
 * each `$?` capture the OTHER command's exit. We hold a per-proc tail promise: a
 * command writes only once the previous one on the same shell has finished, so
 * writes are single-file. The entry is deleted once the shell goes idle, so the
 * NEXT command on an idle shell writes synchronously (no microtask hop) —
 * preserving the single-command happy path exactly (listener + write in the same
 * tick the caller invokes runCommand). Keyed weakly so a disposed process drops
 * its tail.
 */
const commandTails = new WeakMap<TerminalProcess, Promise<void>>();

/**
 * How long a starting shell gets to show its first prompt before its commands
 * are typed with a sentinel instead (its own start files replaced the hook).
 */
const PROMPT_REPORT_DEADLINE_MS = 5_000;

/** Shells that showed no prompt before the deadline: their later commands do not wait for one again. */
const silent = new WeakSet<TerminalProcess>();

/** Resolves once the shell has shown a prompt; false when it reports none in time. */
async function reportsPrompt(
  proc: TerminalProcess,
  prompt: PromptSignal,
  signal: AbortSignal | undefined,
): Promise<boolean> {
  if (silent.has(proc)) return false;
  const outcome = await waitFor(() => (prompt.seen ? true : undefined), {
    wakeOn: [(wake) => prompt.onPrompt(wake)],
    timeoutMs: PROMPT_REPORT_DEADLINE_MS,
    signal,
  });
  if (outcome.status === 'timeout') silent.add(proc);
  return outcome.status === 'ready';
}

/**
 * Write `command` to a shared shell and collect output until the shell reports
 * its prompt, or, in a shell that reports none, until the sentinel `printf`
 * typed after the command prints. Returns the captured output (best-effort
 * stripped of the echoed command) + the exit code.
 *
 * Serialized per shared process: a command writes only once the previous one on
 * the same shell finishes, so concurrent callers never interleave their writes
 * on the single stdin and each `$?` reflects its OWN command.
 */
export function runCommand(
  proc: TerminalProcess,
  command: string,
  marker: string,
  timeoutMs: number,
  /** Optional turn-abort signal; firing it finishes the command immediately
   *  (timedOut=false) without waiting for the sentinel or the timeout. */
  signal?: AbortSignal,
): Promise<{ output: string; exitCode: number | null; timedOut: boolean }> {
  // Idle shell (no pending tail) → write synchronously (undefined). Busy shell →
  // defer this command's writes until the current tail settles.
  const startWrites = commandTails.get(proc);
  const run = runCommandSerialized(proc, command, marker, timeoutMs, startWrites, signal);
  // This command becomes the new tail; later callers wait on it. Swallow
  // rejections (it never rejects today) so one failure can't poison the queue.
  const settled = run.then(
    () => {},
    () => {},
  );
  commandTails.set(proc, settled);
  // Once this command settles, if nothing newer queued behind it, the shell is
  // idle again — drop the entry so the next command writes synchronously.
  void settled.then(() => {
    if (commandTails.get(proc) === settled) commandTails.delete(proc);
  });
  return run;
}

function runCommandSerialized(
  proc: TerminalProcess,
  command: string,
  marker: string,
  timeoutMs: number,
  /** Resolves when it's this command's turn to write; undefined = write now. */
  startWrites: Promise<void> | undefined,
  /** Turn-abort signal; firing it finishes immediately (see runCommand). */
  signal: AbortSignal | undefined,
): Promise<{ output: string; exitCode: number | null; timedOut: boolean }> {
  return new Promise((resolve) => {
    let acc = '';
    let settled = false;
    let typed: TypedCommand | undefined;
    const finish = (exitCode: number | null, timedOut: boolean): void => {
      if (settled) return;
      settled = true;
      unsubData();
      unsubExit();
      unsubPrompt();
      clearTimeout(timer);
      if (onAbort) signal?.removeEventListener('abort', onAbort);
      typed?.remove();
      const output = cleanOutput(acc, `${command}\n${typed?.line ?? ''}`, marker);
      const waiting = timedOut ? unfinishedPrompt(acc) : undefined;
      if (waiting === undefined) {
        resolve({ output, exitCode, timedOut });
        return;
      }
      // The shell sits at a continuation prompt (`heredoc>`): every later command
      // would be swallowed as more of this one. Ctrl-C drops only that input.
      proc.write('\u0003');
      resolve({
        output: `${output}\n[the shell was waiting for the rest of an unfinished command (${waiting}); cancelled it with Ctrl-C]`,
        exitCode,
        timedOut,
      });
    };
    // Already aborted before we even start? Finish immediately — don't write to
    // the shell, don't arm a timeout. The command never runs; null exit.
    if (signal?.aborted) {
      // `finish` below isn't fully wired yet (unsubData/unsubExit/timer are
      // declared after this point), so resolve directly for the pre-armed case.
      resolve({ output: '', exitCode: null, timedOut: false });
      return;
    }
    // Abort while waiting/running → stop awaiting the sentinel and resolve with a
    // null exit (the command may have partially run; we report what we captured).
    // We deliberately do NOT kill the shared shell here — it is user-facing and
    // may be hosting other work; we only detach this command's reader.
    const onAbort = (): void => finish(null, false);
    signal?.addEventListener('abort', onAbort, { once: true });
    // Compile the sentinel matcher ONCE — `marker` is fixed for this call. The
    // sentinel is `<marker> <digits>`; the marker is `__MOXXY_DONE_<hex>__`, so
    // nothing in it is a regex metacharacter and it needs no escaping. Anchor the
    // match to a REAL newline — `\n` only, NOT the regex `^` — so command OUTPUT
    // that merely CONTAINS the literal string (echoing a captured transcript,
    // grepping a file) cannot false-trigger completion. (`^` is deliberately
    // excluded: we scan a SLICE of the buffer for O(n) cost, and `^` would match
    // the slice's first char even when that char is mid-line — a hostile line
    // like `prefix<marker> 137` whose `<marker>` happens to land at the slice
    // start would otherwise spoof an attacker-chosen exit code. By requiring a
    // literal `\n`, a sentinel is only ever recognized when a genuine newline
    // precedes it in the buffer.) printf always appends a trailing `\n`.
    const sentinel = new RegExp(`\\n${marker} (\\d+)\\r?\\n`);
    // Re-scanning the whole accumulated buffer per chunk is O(n^2). The sentinel
    // appears exactly once (unique marker) and we finish on first match, so it
    // suffices to scan only the new chunk plus a carry-over of the previous
    // tail long enough to catch a sentinel split across the chunk boundary:
    // a leading newline + marker + space + a generous run of digits + trailing
    // newline.
    const carry = marker.length + 64;
    // The shell ALWAYS echoes the command (and our printf) on their own lines, so
    // a real sentinel is always preceded by a newline IN the buffer — we never
    // need to treat the very first byte of the stream as a line start. To keep
    // the `\n`-anchored match correct across the slice boundary, the scan window
    // is widened by one extra leading char so the newline that precedes a
    // sentinel can never be sliced away (see `scanStart` below).
    let scanFrom = 0;
    const unsubData = proc.onData((d) => {
      // Begin the scan window just before the bytes that could only now have
      // completed a sentinel that started in an earlier chunk.
      let from = Math.max(scanFrom, acc.length - carry, 0);
      acc += d;
      // Bound the accumulator: keep only the tail. The sentinel lives at the
      // end of the stream, so trimming the head never drops it. Shift the scan
      // index down by the trimmed amount so the carry-window math stays correct.
      if (acc.length > MAX_ACC) {
        const removed = acc.length - MAX_ACC;
        acc = acc.slice(removed);
        from = Math.max(0, from - removed);
      }
      // Scan from one char BEFORE `from` so the newline that precedes a sentinel
      // straddling the carry boundary is inside the window (the match needs the
      // leading `\n`). Slicing exactly at `from` could otherwise drop that
      // newline and miss — or, with a bare `^` anchor, falsely match — the
      // sentinel. Backing up one char keeps the real preceding newline in scope.
      const scanStart = Math.max(0, from - 1);
      // At the TRUE stream start (scanStart === 0) a sentinel may legitimately be
      // the very first line, with no real newline before it. Prepend a synthetic
      // `\n` ONLY there so the `\n`-anchored match recognizes it — this never
      // creates a false mid-stream line start, because it's applied solely when
      // the slice begins at byte 0 of the whole stream.
      const hay = scanStart > 0 ? acc.slice(scanStart) : `\n${acc}`;
      sentinel.lastIndex = 0;
      const m = sentinel.exec(hay);
      if (m) finish(Number(m[1]), false);
      // Everything before this point can never start a future sentinel match.
      scanFrom = Math.max(0, acc.length - carry);
    });
    // If the shared shell dies while this command runs (user types `exit`, the
    // shell crashes, the process is killed), the sentinel never arrives — finish
    // immediately with the shell's exit code rather than hanging to the full
    // timeout (up to 600s) on a known-dead process.
    const unsubExit = proc.onExit((code) => finish(code, false));
    let unsubPrompt = (): void => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Two writes to the interactive shell: the command, then the sentinel whose
    // $? reflects the command's exit. A leading newline before the printf
    // terminates any dangling/unterminated command line (trailing backslash,
    // unbalanced quote) so the sentinel is always emitted rather than consumed
    // as a continuation — otherwise such a command would always time out. The
    // printf starts its own output with a newline too: shell hooks (zsh
    // `preexec` setting the window title) print right before it, and the
    // sentinel is only recognized at the start of a line. On a non-PTY pipe the
    // shell still runs both sequentially.
    const writeAndArm = (hooked: boolean): void => {
      if (settled) return; // shell died (or we were torn down) before our turn
      // The shell is ALREADY dead at write time (it exited before our turn, or
      // in the TOCTOU window between getSharedTerminal returning it and now).
      // `onExit` won't fire again — it already fired and is single-shot — so a
      // bare write would hang to the full timeout (up to 600s) on a known-dead
      // process. Finish immediately instead. Reported as timedOut=false / null
      // exit: the command never actually ran, so there is no real exit status.
      if (!proc.alive) {
        finish(null, false);
        return;
      }
      timer = setTimeout(() => finish(null, true), timeoutMs);
      typed = typeable(command, marker);
      if (hooked && proc.prompt) {
        // Nothing follows the command on the terminal's input, where the
        // program it starts could read it: the shell says when it is done. A
        // prompt drawn again for anything else (an empty Enter, a Ctrl-C, the
        // end of a command the user typed) started no command since, so it is
        // not this one's; a blank line starts none, and any prompt ends it.
        const before = proc.prompt.commands;
        const blank = command.trim() === '';
        unsubPrompt = proc.prompt.onPrompt((exitCode, commands) => {
          if (blank || commands > before) finish(exitCode, false);
        });
        proc.write(`${typed.line}\n`);
        return;
      }
      proc.write(`${typed.line}\n`);
      proc.write(`\n${sentinelPrintf(marker)}\n`);
    };
    // A shell with no prompt report, or one that has shown its prompt already,
    // is decided on the spot, which keeps the single-command path synchronous.
    const start = (): void => {
      if (!proc.prompt || proc.prompt.seen) writeAndArm(proc.prompt !== undefined);
      else void reportsPrompt(proc, proc.prompt, signal).then(writeAndArm);
    };
    // Idle shell → write now. Busy shell → wait our turn; the timeout clock only
    // starts when we write, so a command queued behind a slow predecessor
    // doesn't burn its budget waiting.
    if (startWrites) void startWrites.then(start);
    else start();
  });
}

/**
 * A terminal takes typed input through a buffer of about a kilobyte, and the
 * shell redraws the line as each character arrives. A long or multi-line
 * command typed in can lose characters, and a lost heredoc end line leaves the
 * shell waiting forever. Such a command goes to a file the shell sources, so
 * only one short line is typed and what it changes (cd, exports) stays, as if
 * typed. Windows shells keep the typed form: `.` sourcing is POSIX.
 */
const TYPED_LIMIT = 512;

interface TypedCommand {
  readonly line: string;
  remove(): void;
}

function typeable(command: string, marker: string): TypedCommand {
  // A trailing backslash joins the next typed line to the command; in a file it ends with it.
  const oneShortLine = !command.includes('\n') && command.length <= TYPED_LIMIT && !command.endsWith('\\');
  if (process.platform === 'win32' || oneShortLine) {
    return { line: command, remove: () => {} };
  }
  const file = join(tmpdir(), `moxxy-command-${marker}.sh`);
  writeFileSync(file, `${command}\n`, { mode: 0o600 });
  return {
    line: `. '${file.replace(/'/g, `'\\''`)}'`,
    remove: () => rmSync(file, { force: true }),
  };
}

/** zsh's continuation prompt (`heredoc> `, `dquote> `, `for if> `) as the last line shown. */
const CONTINUATION_PROMPT = /^((?:[a-z]+ )*[a-z]+)>$/u;

function unfinishedPrompt(raw: string): string | undefined {
  const last = plainText(raw).split('\n').filter((line) => line.trim() !== '').at(-1) ?? '';
  return CONTINUATION_PROMPT.exec(last.trimEnd())?.[1];
}

/** The shell command that prints `<marker> <exit code>` on a line of its own. */
function sentinelPrintf(marker: string): string {
  return `printf '\\n%s %s\\n' "${marker}" "$?"`;
}

// Terminal control sequences an interactive shell mixes into its output: OSC
// (window title, cwd), CSI (colors, cursor, bracketed paste) and the remaining
// two-byte escapes (keypad mode).
const CONTROL_SEQUENCE = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b\[[0-?]*[ -/]*[@-~]|\u001b[ -/]*[0-~]/gu;
const OVERSTRUCK = /[^\n\u0008]\u0008/gu;

/**
 * What the terminal shows as text: control sequences dropped, backspaced
 * characters erased, and a line rewritten after a carriage return (a prompt
 * redraw, a progress bar) reduced to what it ends up as.
 */
function plainText(raw: string): string {
  let text = raw.replace(CONTROL_SEQUENCE, '');
  for (let before = ''; before !== text; ) {
    before = text;
    text = text.replace(OVERSTRUCK, '');
  }
  return text
    .split('\n')
    .map((line) => {
      const shown = line.replace(/\r+$/u, '');
      return shown.slice(shown.lastIndexOf('\r') + 1);
    })
    .join('\n');
}

/** Strip the echoed command + sentinel lines so the model sees just the output. */
function cleanOutput(acc: string, command: string, marker: string): string {
  // A multi-line command is echoed by an echo-on PTY one line at a time; none of
  // those echoed lines equals the full `command`, so match each command line
  // independently. (Single-line commands are the trivial one-element case.)
  const commandLines = new Set(
    command
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0), // never strip blank output lines
  );
  return plainText(acc)
    .split('\n')
    .filter((line) => !line.includes(marker) && !commandLines.has(line.trim()))
    .join('\n')
    .trim();
}
