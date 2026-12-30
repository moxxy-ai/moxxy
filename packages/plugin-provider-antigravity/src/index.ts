import { defineProvider, definePlugin, type AgentStepEvent, type AgentStepRequest, type ProviderRequest } from '@moxxy/sdk';
import { ANTIGRAVITY_CLI, agentMcpSources, checkAgentCli } from '@moxxy/agent-connection-kit';
import { acpModel, acpSessions, AcpAgentProvider, type AcpAgentSpec } from '@moxxy/plugin-provider-acp';
import { antigravitySavedSession } from './antigravity-saved-session.js';
import { chatsFolder, discover, savedChatsRemoved, startAgent } from './connection.js';
import { readLimit, turnLimit } from './usage.js';
import { login, logout, status } from './auth.js';

export const agent: AcpAgentSpec = {
  providerId: 'antigravity',
  label: ANTIGRAVITY_CLI.name,
  defaultModel: 'default',
  loginCommand: 'agy acp --login',
  mcpServerName: 'moxxy',
  catalog: true,
  // It lists no timer it set.
  hidesBackgroundWork: true,
  saysHowCommandsEnd: true,
  // agy saves an MCP server's instructions to a file the model opens only when it looks up a tool.
  rulesWithFirstMessage: true,
  interactiveMode: 'default',
  moxxyToolPrefix: 'mcp_moxxy_',
  ownTools: new Set(['Read', 'Write', 'Edit', 'Glob', 'Grep', 'Bash', 'load_skill', 'load_tool', 'synthesize_skill', 'reload_skills']),
  skillFolders: [],
  savedSession: (error, sessionId) => antigravitySavedSession(error, sessionId, chatsFolder()),
};

const sessions = () => acpSessions(agent.providerId);

class GoogleAgentProvider extends AcpAgentProvider {
  private selected(model: string): string {
    const id = !model || model === agent.defaultModel ? this.models[0]?.id : model;
    if (!id || id === agent.defaultModel || !this.models.some((item) => item.id === id)) {
      throw new Error('This model is unavailable on your Google account. Choose another Antigravity model.');
    }
    return id;
  }

  override async prepareModel(model: string): Promise<void> {
    this.selected(model);
  }

  override async *stream(req: ProviderRequest) {
    yield* super.stream({ ...req, model: this.selected(req.model) });
  }

  override async *agentStep(req: AgentStepRequest): AsyncIterable<AgentStepEvent> {
    const model = this.selected(req.model);
    let message = '';
    let hasUsage = false;
    for await (const event of super.agentStep({ ...req, model })) {
      if (event.type === 'message') message = event.text;
      if (event.type === 'usage') hasUsage = true;
      yield event;
    }
    if (req.signal.aborted) return;
    const limit = turnLimit(await readLimit(model, req.signal), { message, hasUsage });
    if (limit) yield { type: 'account_limit', limit };
  }
}

export const antigravityProvider = defineProvider({
  name: agent.providerId,
  agentName: agent.label,
  models: [acpModel(agent.defaultModel)],
  agentCli: {
    check: (opts) => checkAgentCli(ANTIGRAVITY_CLI, { refresh: opts?.refresh === true }, {
      signIn: async () => ({ signedIn: (await status()).authState === 'signed-in' }),
    }),
    models: async () => (await discover()).models.map(acpModel),
    closeSessions: () => sessions().endAll(),
  },
  mcpSources: agentMcpSources({ agent: agent.label, chat: (id) => sessions().running(id), readOwn: async () => null }),
  async resolveCredentials({ providerConfig, host }) {
    const choices = await discover();
    const model = providerConfig.model;
    if (typeof model === 'string' && model && model !== agent.defaultModel && !choices.models.includes(model)) {
      throw new Error('This model is unavailable on your Google account. Choose another Antigravity model.');
    }
    return { ...providerConfig, ...choices, cwd: host.cwd, model: model === agent.defaultModel ? choices.defaultModel : model };
  },
  createClient(config) {
    const models = Array.isArray(config.models) ? config.models.filter((id): id is string => typeof id === 'string') : [];
    const selected = typeof config.model === 'string' && config.model !== agent.defaultModel ? config.model : config.defaultModel;
    return new GoogleAgentProvider({
      agent, startAgent, models,
      ...(typeof selected === 'string' ? { model: selected } : {}),
      ...(typeof config.cwd === 'string' ? { cwd: config.cwd } : {}),
    });
  },
  auth: {
    kind: 'oauth', serviceName: 'Google', login, status,
    async logout() {
      await sessions().endAll();
      return logout();
    },
  },
});

export default definePlugin({
  name: '@moxxy/plugin-provider-antigravity',
  version: '0.0.0',
  providers: [antigravityProvider],
  hooks: {
    onShutdown: async (ctx) => {
      await Promise.all([sessions().close(String(ctx.sessionId)), savedChatsRemoved()]);
    },
    // A cleared conversation goes on with an agy that knows nothing of the old one.
    onReset: (ctx) => sessions().close(String(ctx.sessionId)),
    onIdleCheck: (ctx) => sessions().inUse(String(ctx.sessionId)),
  },
});
