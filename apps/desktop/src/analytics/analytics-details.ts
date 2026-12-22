/**
 * What each analytics choice collects, in the words the "Read more" window
 * shows. Kept next to the choices so the text and the switch stay one thing.
 * It mirrors docs/data-flow.md: change both together.
 */

export type ChoiceKey = 'basicAnalytics' | 'featureUsage' | 'errorDiagnostics';

export interface ChoiceDetails {
  readonly label: string;
  readonly summary: string;
  readonly collects: ReadonlyArray<string>;
  readonly why: string;
  readonly keptFor: string;
}

export const CHOICE_ORDER: ReadonlyArray<ChoiceKey> = ['basicAnalytics', 'featureUsage', 'errorDiagnostics'];

export const CHOICE_DETAILS: Readonly<Record<ChoiceKey, ChoiceDetails>> = {
  basicAnalytics: {
    label: 'Basic analytics',
    summary: 'Launches, sessions, active time and task counts linked by a random ID.',
    collects: [
      'A random ID made for this installation (not linked to your name, email or account)',
      'App version, operating system (macOS, Windows or Linux) and processor type (arm64 or x64)',
      'Time of each event, in UTC',
      'That Moxxy was launched, which days you used it, sessions and how long the window was active',
      'Setup steps reached (including whether automatic Node and CLI setup succeeded and how long it took), first successful task and task outcomes',
    ],
    why: 'To count how many people use Moxxy, whether setup works and whether tasks succeed, so we know what to fix first.',
    keptFor: 'Up to 90 days. The 90 days is a target; turning this off deletes the ID and any events not yet sent.',
  },
  featureUsage: {
    label: 'Feature usage',
    summary: 'Views, tools, attachments, models, connections, sign-in types and speed. Needs basic analytics.',
    collects: [
      'Which screens you open and which built-in actions you use (such as chats, workspaces, voice, workflows, skills, MCP or updates)',
      'Built-in tool usage: browser, terminal, bash and computer use — the operation type (such as click, type, navigate or run), outcome, call count and total time',
      'Attachment categories (image, audio, document or file) and how many you attach, never file names or contents',
      'The provider, model family and catalog model name (for example claude-sonnet-5-5, or custom if not in the catalog), reasoning effort, execution path and connection type',
      'The kind of sign-in used (API key, OAuth or agent-managed), never the key or account',
      'Whether an action or task succeeded and timing metrics (startup, opening a chat, first token, task, transcription and long UI tasks)',
    ],
    why: 'To see which features are used and where Moxxy is slow, so we improve those first. It needs Basic analytics, which supplies the random ID.',
    keptFor: 'Up to 90 days. Turning this off removes any events not yet sent.',
  },
  errorDiagnostics: {
    label: 'Error diagnostics',
    summary: 'Automatic error reports with app state and up to 5 minutes of recent actions.',
    collects: [
      'The error type, error code, app version, build ID, operating system, processor type and which Moxxy process failed (main, window or runner)',
      'How a process ended (exit code or signal, phase and uptime) or the structured failure category (connection state, OS error/syscall or tool validation field/type — never input values)',
      'Where in Moxxy’s own code it failed (up to 40 bundle stack frames and source-map IDs)',
      'Which screen was open, workspace count, whether a workspace or attachment was present, and the connection and streaming state',
      'Up to 50 recent app actions from the last 5 minutes',
    ],
    why: 'To find and fix crashes and failures without asking you to describe them. Reports never contain the analytics ID.',
    keptFor: 'Up to 30 days. You can still review and send a report by hand when this is off.',
  },
};

/** Said in every window, whatever the choice. */
export const NEVER_COLLECTED =
  'Never your chats, prompts, files, file paths, commands, tool inputs or results, screenshots, audio, passwords, API keys or account details.';

export const LEGAL_NOTE =
  'Each choice is optional, off by default and separate from the others. We rely on your consent (Art. 399 of the Polish Electronic Communications Law and Art. 6(1)(a) GDPR). You can withdraw it at any time in Settings → Analytics. Withdrawing does not undo data already sent.';
