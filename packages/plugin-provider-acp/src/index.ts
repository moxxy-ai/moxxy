import { defineProvider, definePlugin } from '@moxxy/sdk';
import { OPENCODE_CLI, agentMcpSources, checkAgentCli } from '@moxxy/agent-connection-kit';
import { OPENCODE_FREE_MODELS, OPENCODE_PROVIDER_ID, OPENCODE_SERVICE_NAME } from './constants.js';
import { OPENCODE_AGENT } from './agents.js';
import { acpModel, acpSessions, createAcpAgentClient, type AcpAgentProviderConfig } from './agent-provider.js';
import { authError, checkOpenCode, listOpenCodeModels, opencodeLogin, opencodeLogout, opencodeStatus, openCodeSignIn, readOpenCodeMcpServers, readOpenCodeRules, resolveOpenCodeExecutable } from './login.js';
import { openCodeOwnAutoApprove } from './rules.js';

export const opencodeProviderDef = defineProvider({
  name: OPENCODE_PROVIDER_ID,
  agentName: OPENCODE_AGENT.label,
  models: OPENCODE_FREE_MODELS.map(acpModel),
  agentCli: {
    check: (opts) => {
      const command = resolveOpenCodeExecutable();
      return checkAgentCli(OPENCODE_CLI, { command, refresh: opts?.refresh === true }, { signIn: () => openCodeSignIn(command) });
    },
    models: async () => (await listOpenCodeModels(resolveOpenCodeExecutable())).map(acpModel),
    // A running OpenCode session keeps the old account; a sign-out ends them first.
    closeSessions: () => acpSessions().endAll(),
  },
  mcpSources: agentMcpSources({
    agent: OPENCODE_AGENT.label,
    chat: (sessionId) => acpSessions().running(sessionId),
    readOwn: async (cwd) => {
      const names = await readOpenCodeMcpServers(resolveOpenCodeExecutable())({ cwd });
      return names ? names.filter((name) => name !== OPENCODE_AGENT.mcpServerName).map((name) => ({ name, status: 'unknown' as const })) : null;
    },
  }),
  ownAutoApprove: ({ cwd }) => openCodeOwnAutoApprove(cwd, readOpenCodeRules(resolveOpenCodeExecutable())),
  createClient: (config) => createAcpAgentClient(providerConfigFrom(config)),
  async resolveCredentials({ providerConfig, host }) {
    const config = { ...providerConfig, cwd: host.cwd };
    const executable = resolveOpenCodeExecutable(config);
    const status = await checkOpenCode(executable);
    if (status.state !== 'signed-in') throw authError(status);
    // The picker offers exactly what the person's OpenCode can run.
    return { ...config, executable, models: await listOpenCodeModels(executable) };
  },
  // No validateKey: readiness is reported by the installed OpenCode.
  auth: {
    kind: 'oauth',
    serviceName: OPENCODE_SERVICE_NAME,
    login: opencodeLogin,
    logout: opencodeLogout,
    status: opencodeStatus,
  },
});

export const acpAgentPlugin = definePlugin({
  name: '@moxxy/plugin-provider-acp',
  version: '0.0.0',
  providers: [opencodeProviderDef],
  hooks: {
    // The conversation's agent ends with it; its session stays saved by the agent, to load.
    onShutdown: (ctx) => acpSessions().close(String(ctx.sessionId)),
    // A cleared conversation goes on with an agent that knows nothing of the old one.
    onReset: (ctx) => acpSessions().close(String(ctx.sessionId)),
    onIdleCheck: (ctx) => acpSessions().inUse(String(ctx.sessionId)),
  },
});

export default acpAgentPlugin;

function providerConfigFrom(config: Readonly<Record<string, unknown>>): AcpAgentProviderConfig {
  const text = (key: string) => (typeof config[key] === 'string' && config[key] !== '' ? (config[key] as string) : undefined);
  const executable = text('executable');
  const model = text('model');
  const defaultModel = text('defaultModel');
  const cwd = text('cwd');
  const models = Array.isArray(config.models) ? config.models.filter((id): id is string => typeof id === 'string' && id !== '') : [];
  return {
    ...(executable ? { executable } : {}),
    ...(model ? { model } : {}),
    ...(defaultModel ? { defaultModel } : {}),
    ...(cwd ? { cwd } : {}),
    ...(models.length > 0 ? { models } : {}),
  };
}

export { OPENCODE_PROVIDER_ID, OPENCODE_SERVICE_NAME, OPENCODE_EXECUTABLE_ENV, OPENCODE_DEFAULT_MODEL, OPENCODE_FREE_MODELS } from './constants.js';
export { OPENCODE_AGENT, type AcpAgentSpec } from './agents.js';
export { AcpAgentProvider, acpModel, acpSessions, createAcpAgentClient, type AcpAgentProviderConfig } from './agent-provider.js';
export type { AcpConnection, StartAcpAgent } from './start-agent.js';
export type { CommandAccess, LeftCommand } from './left-commands.js';
export { opencodeTarget, spawnOpenCodeAcp } from './executable.js';
export {
  __setOpenCodeCommandRunner,
  checkOpenCode,
  listOpenCodeModels,
  opencodeLogin,
  opencodeLogout,
  opencodeStatus,
  resolveOpenCodeExecutable,
  type OpenCodeState,
  type OpenCodeStatus,
} from './login.js';
