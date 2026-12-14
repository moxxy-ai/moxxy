import type { ClientSession as Session } from '@moxxy/sdk';
import { skillsForChat, toolsForChat } from '@moxxy/channel-kit';
import type { ChannelLogger } from './discord-like.js';

export interface SlashCallbacks {
  /** Toggle auto-approve and return its new value (so we can echo the right message). */
  toggleYolo(): Promise<boolean>;
  /** Handle `/voice [on|off|status]` — persist + apply, return the reply text. */
  voice(arg: string): Promise<string>;
  /** Handle `/model [name|default]` — show / switch / reset this bot's model. */
  model(arg: string): Promise<string>;
  /** `/call` — start a voice call; returns where it is (or why not). */
  call(): Promise<string>;
  /** `/hangup` — end the voice call. */
  hangup(): string;
  /** Apply a `session-action` result emitted from a registered command. */
  performSessionAction(action: 'new' | 'clear' | 'exit', notice: string | undefined): Promise<string>;
}

/**
 * Slash-command dispatcher shared by the plain-text path (`/info` typed as a
 * message) and the application-command path (a real Discord slash command —
 * the interaction handler routes both here). Returns the reply text to send.
 *
 * First tries the shared `session.commands` registry — the universal commands
 * (/info, /clear, /new, /exit, /help) plus plugin-contributed ones — then
 * falls through to Discord-local cases (/auto-approve alias /yolo, /tools, /skills). /cancel and
 * /allow, /deny are handled by the message/interaction layer (they need channel
 * state this dispatcher doesn't carry).
 */
export async function runSlash(
  name: string,
  args: string,
  session: Session,
  cb: SlashCallbacks,
): Promise<string> {
  const registered = session.commands.get(name);
  if (registered) {
    try {
      const result = await registered.handler({
        channel: 'discord',
        sessionId: session.id,
        args,
        session,
      });
      if (result.kind === 'text') return result.text;
      if (result.kind === 'session-action') {
        return cb.performSessionAction(result.action, result.notice);
      }
      if (result.kind === 'error') return `error: ${result.message}`;
      return `✓ /${name}`;
    } catch (err) {
      return `command /${name} failed: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  switch (name) {
    case 'auto-approve':
    case 'yolo': {
      const enabled = await cb.toggleYolo();
      return enabled
        ? '⚠ auto-approve ON — tool calls run without asking for the rest of this session'
        : 'auto-approve OFF — tool prompts will resume';
    }
    case 'voice':
      return cb.voice(args);
    case 'model':
      return cb.model(args);
    case 'call':
      return cb.call();
    case 'hangup':
      return cb.hangup();
    case 'tools':
      return toolsForChat(session, args);
    case 'skills':
      return skillsForChat(session, args);
    default:
      return `unknown command: /${name} (try /help)`;
  }
}

/** Discord application-command name constraint. */
const COMMAND_NAME_RE = /^[a-z0-9_-]{1,32}$/;

/** A chat-input command option (Discord API: type 3 = STRING). */
export interface AppCommandOptionJson {
  readonly type: 3;
  readonly name: string;
  readonly description: string;
  readonly required: boolean;
  /** Discord asks the bot for suggestions as the user types this option. */
  readonly autocomplete?: boolean;
}

export interface AppCommandJson {
  readonly name: string;
  readonly description: string;
  readonly options?: ReadonlyArray<AppCommandOptionJson>;
}

/** The option chat-input commands read their argument from (`/model name:…`). */
export const APP_COMMAND_ARG_OPTION = 'name';

/** `/tools word:…` and `/skills word:…`: show only the ones that match, with what they do. */
const FILTER_OPTION: AppCommandOptionJson = {
  type: 3,
  name: APP_COMMAND_ARG_OPTION,
  description: 'A word: show only the matching ones, with what they do',
  required: false,
};

/**
 * Build the application-command list to publish: the shared registry commands
 * (parity with Telegram's `publishBotCommands`) plus the Discord-local ones.
 * Names that don't fit Discord's `^[a-z0-9_-]{1,32}$` constraint are skipped
 * (they remain reachable as plain-text `/name` messages); descriptions are
 * clamped to Discord's 1..100 chars.
 */
export function buildAppCommands(session: Session): AppCommandJson[] {
  const LOCAL: AppCommandJson[] = [
    { name: 'auto-approve', description: 'Toggle auto-approve: tool calls run without asking' },
    { name: 'voice', description: 'Toggle spoken voice replies' },
    {
      name: 'model',
      description: 'Show or switch the model this bot uses',
      options: [
        {
          type: 3,
          name: APP_COMMAND_ARG_OPTION,
          description: 'provider::model, a model id, or "default"',
          required: false,
          autocomplete: true,
        },
      ],
    },
    { name: 'call', description: 'Start a voice call with the bot' },
    { name: 'hangup', description: 'End the voice call' },
    { name: 'tools', description: 'List the tools the active session can call', options: [FILTER_OPTION] },
    { name: 'skills', description: 'List the discovered skills', options: [FILTER_OPTION] },
    { name: 'cancel', description: 'Abort the current turn' },
    { name: 'allow', description: 'Allow this guild channel to drive moxxy (paired user only)' },
    { name: 'deny', description: 'Remove this guild channel from the allow-list' },
  ];
  const shared = session.commands
    .listForChannel('discord')
    .map((c) => ({ name: c.name, description: c.description }));
  const seen = new Set(shared.map((c) => c.name));
  return [...shared, ...LOCAL.filter((c) => !seen.has(c.name))]
    .filter((c) => COMMAND_NAME_RE.test(c.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((c) => ({
      ...c,
      description: (c.description || c.name).slice(0, 100) || c.name,
    }));
}

/** The slice of a discord.js application-command manager we publish through. */
export interface AppCommandPublisher {
  set(commands: ReadonlyArray<AppCommandJson>): Promise<unknown>;
}

/**
 * Publish the commands to Discord so they appear in the client's "/" picker.
 * Best-effort: a network failure here doesn't block channel startup — the
 * commands still work as plain-text messages.
 */
export async function publishAppCommands(
  publisher: AppCommandPublisher | null,
  session: Session | null,
  logger?: ChannelLogger,
): Promise<void> {
  if (!publisher || !session) return;
  try {
    await publisher.set(buildAppCommands(session));
  } catch (err) {
    logger?.warn('discord commands.set failed', {
      err: err instanceof Error ? err.message : String(err),
    });
  }
}
