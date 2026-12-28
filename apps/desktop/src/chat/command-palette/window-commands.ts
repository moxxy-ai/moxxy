import type { CommandInfo } from './types';

/** Actions of the terminal client that do nothing in a window: it has no process to quit, and its menus are its help. */
const NOT_HERE: ReadonlySet<string> = new Set(['exit', 'help']);
const CHANNEL = 'desktop';

/** The run's actions a window offers, in the palette and in the slash menu alike. */
export function windowCommands(commands: ReadonlyArray<CommandInfo>): CommandInfo[] {
  return commands.filter((command) => !NOT_HERE.has(command.name) && (!command.channels || command.channels.includes(CHANNEL)));
}
