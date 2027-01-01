import { homedir } from 'node:os';
import { defineProvider, definePlugin, MoxxyError } from '@moxxy/sdk';
import { CODEX_CLI, agentMcpSources, checkAgentCli } from '@moxxy/agent-connection-kit';
import { CODEX_AGENT_NAME, CODEX_AGENT_PROVIDER_ID, CODEX_SERVICE_NAME } from './constants.js';
import { CODEX_AGENT_STARTER_MODEL, codexAgentModels, codexSessions, createCodexAgentClient, type CodexAgentProviderConfig } from './agent-provider.js';
import { codexTarget, spawnCodexAppServer } from './executable.js';
import { codexOwnAutoApprove, codexOwnMcp } from './own-settings.js';
import { codexOfferedModels } from './offered-models.js';
import { authError, checkCodexAuth, codexLogin, codexLogout, codexSignIn, codexStatus, resolveCodexExecutable } from './login.js';

export const codexAgentProviderDef = defineProvider({
  name: CODEX_AGENT_PROVIDER_ID,
  agentName: CODEX_AGENT_NAME,
  models: codexAgentModels,
  starterModel: CODEX_AGENT_STARTER_MODEL,
  agentCli: {
    check: (opts) => {
      const command = resolveCodexExecutable();
      return checkAgentCli(CODEX_CLI, { command, refresh: opts?.refresh === true }, { signIn: () => codexSignIn(command) });
    },
    // Asked outside any project, so no folder's config narrows the list.
    models: () => codexOfferedModels(homedir(), spawnCodexAppServer(resolveCodexExecutable())),
    // A running `codex app-server` holds the sign-in and writes it back; a sign-out ends them first.
    closeSessions: () => codexSessions().endAll(),
  },
  mcpSources: agentMcpSources({
    agent: 'Codex',
    chat: (sessionId) => codexSessions().running(sessionId),
    readOwn: (cwd) => codexOwnMcp(cwd, spawnCodexAppServer(resolveCodexExecutable())),
  }),
  ownAutoApprove: ({ cwd }) => codexOwnAutoApprove(cwd, spawnCodexAppServer(resolveCodexExecutable())),
  createClient: (config) => createCodexAgentClient(providerConfigFrom(config)),
  async resolveCredentials({ providerConfig, host }) {
    const config = { ...providerConfig, cwd: host.cwd };
    const executable = resolveCodexExecutable(config);
    const status = await checkCodexAuth(executable);
    if (status.state !== 'signed-in') throw authError(status);
    try {
      codexTarget(executable);
    } catch (err) {
      throw new MoxxyError({
        code: 'AUTH_INVALID',
        message: err instanceof Error ? err.message : String(err),
        context: { provider: CODEX_AGENT_PROVIDER_ID, executable },
      });
    }
    return { ...config, executable };
  },
  // No validateKey: readiness is reported by the installed Codex CLI.
  auth: {
    kind: 'oauth',
    serviceName: CODEX_SERVICE_NAME,
    login: codexLogin,
    logout: codexLogout,
    status: codexStatus,
  },
});

export const codexAgentPlugin = definePlugin({
  name: '@moxxy/plugin-provider-codex-agent',
  version: '0.0.0',
  providers: [codexAgentProviderDef],
  hooks: {
    // The conversation's Codex ends with it; its thread stays saved by Codex, to resume.
    onShutdown: (ctx) => codexSessions().close(String(ctx.sessionId)),
    // A cleared conversation goes on with a Codex that knows nothing of the old one.
    onReset: (ctx) => codexSessions().close(String(ctx.sessionId)),
    onIdleCheck: (ctx) => codexSessions().inUse(String(ctx.sessionId)),
  },
});

export default codexAgentPlugin;

function providerConfigFrom(config: Readonly<Record<string, unknown>>): CodexAgentProviderConfig {
  const text = (key: string) => (typeof config[key] === 'string' && config[key] !== '' ? (config[key] as string) : undefined);
  const executable = text('executable');
  const model = text('model');
  const defaultModel = text('defaultModel');
  const cwd = text('cwd');
  return {
    ...(executable ? { executable } : {}),
    ...(model ? { model } : {}),
    ...(defaultModel ? { defaultModel } : {}),
    ...(cwd ? { cwd } : {}),
  };
}

export { CODEX_AGENT_PROVIDER_ID, CODEX_SERVICE_NAME, CODEX_EXECUTABLE_ENV } from './constants.js';
export {
  CODEX_AGENT_DEFAULT_MODEL,
  CODEX_AGENT_STARTER_MODEL,
  CodexAgentProvider,
  codexAgentModels,
  codexSessions,
  createCodexAgentClient,
  type CodexAgentProviderConfig,
} from './agent-provider.js';
export type { CodexConnection, StartCodexAppServer } from './codex-session.js';
export { codexTarget, spawnCodexAppServer } from './executable.js';
export {
  __setCodexCommandRunner,
  checkCodexAuth,
  codexLogin,
  codexLogout,
  codexStatus,
  resolveCodexExecutable,
  type CodexAuthState,
  type CodexAuthStatus,
} from './login.js';
