import { CLAUDE_CLI, agentCliTargetAt, findAgentCli, type AgentCliTargetOptions } from '@moxxy/agent-connection-kit';

const SHIM = /\.(?:cmd|bat|ps1)$/i;

/**
 * The file the Agent SDK should start for the person's Claude Code. A Windows
 * npm install puts a `.cmd` shim on PATH, which only a shell can run, so what
 * it points at is used instead: the program, or the script of an old version.
 */
export function claudeExecutableForSdk(found: string, opts: AgentCliTargetOptions = {}): string {
  if (!SHIM.test(found)) return found;
  const target = agentCliTargetAt(CLAUDE_CLI, found, opts);
  return target.kind === 'node' ? target.entry : target.command;
}

/**
 * The person's Claude Code CLI as an absolute path for the SDK — on PATH, or
 * where Claude's installer puts it — or `undefined` when it is not installed.
 */
export function resolveClaudeForSdk(command: string): string | undefined {
  const found = findAgentCli(CLAUDE_CLI, { command });
  return found ? claudeExecutableForSdk(found) : undefined;
}

/** The SDK's file for the configured command: a path as given (shim resolved), a bare name looked up. */
export function claudeForSdk(command: string): string | undefined {
  return command.includes('/') || command.includes('\\') ? claudeExecutableForSdk(command) : resolveClaudeForSdk(command);
}
