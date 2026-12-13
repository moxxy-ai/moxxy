/**
 * Settings — providers, MCP servers, and skills.
 *
 * Provider listing comes in three flavours: the runner's *ready* set
 * (`settings.providers`), the onboarding *catalog* (built-ins +
 * admin-registered from the unified config), and live model discovery for
 * admin providers. MCP toggles and skill CRUD round out the settings
 * surface. Vault + desktop-prefs settings live in their own modules
 * (`./vault`, `./prefs`).
 */

import { AGENT_CLIS } from '@moxxy/agent-connection-kit';

import type { ProviderEntry } from '@moxxy/desktop-ipc-contract';
import type { RunnerPool } from '../runner-pool';
import { registerMcpSetupHandlers } from './mcp-setup';
import { getInProcessPlugins, handle, mustRemote, mustSession, resolveSupervisor } from './shared';

export interface SettingsHandlerDeps {
  /** The agent connections read on this computer, listed while no runner is up. */
  readonly agentConnectionsWithoutRunner?: () => Promise<ProviderEntry[]>;
  /** The folder of a workspace (the active one without an id), so the Skills view lists its skills too. */
  readonly workspaceCwd?: (workspaceId?: string) => Promise<string | undefined>;
  /** Restart every workspace's runner (it resumes its conversation), so a changed config is read again. */
  readonly restartRunners?: () => Promise<void>;
}

export function registerSettingsHandlers(pool: RunnerPool, deps: SettingsHandlerDeps = {}): void {
  // ---- Settings -----------------------------------------------------------

  handle('settings.fetchProviderModels', async ({ provider }) => {
    const { fetchProviderModels } = await import('../provider-discovery');
    return await fetchProviderModels(provider, { vault: getInProcessPlugins().vault });
  });
  handle('settings.adminProviders', async () => {
    const { readAdminProviderNames } = await import('../provider-discovery');
    return readAdminProviderNames();
  });
  handle('settings.providerCatalog', async () => {
    // Built-ins (bundled or seeded with the desktop, or the agent connections
    // provisioned on first sign-in) are always pickable. Admin-registered ones
    // come from the unified config so the onboarding dropdown reflects whatever
    // the user already added via `provider_add` (zai, openrouter, …).
    const builtins = ['anthropic', 'openai', 'claude-code', 'codex-agent', 'opencode', 'antigravity'];
    const { readAdminProviderNames } = await import('../provider-discovery');
    const admin = await readAdminProviderNames();
    const seen = new Set<string>();
    return [...builtins, ...admin]
      .filter((name) => {
        if (seen.has(name)) return false;
        seen.add(name);
        return true;
      })
      // A coding agent (its CLI works the turn) is told apart from a model API
      // Moxxy calls itself, so the picker can group them.
      .map((name) => ({ name, kind: Object.hasOwn(AGENT_CLIS, name) ? ('agent' as const) : ('api' as const) }));
  });
  handle('settings.providers', async (args) => {
    const sup = resolveSupervisor(pool, args?.workspaceId);
    const session = sup?.remote();
    if (!session) {
      // On a first run the runner waits for setup; the agents can be installed meanwhile.
      const list = deps.agentConnectionsWithoutRunner ?? (await import('../agent-cli')).agentConnectionsWithoutRunner;
      return list();
    }
    const info = session.getInfo();
    const readySet = new Set(info.readyProviders ?? []);
    // Stored (runtime-registered) entries carry the configure-relevant
    // detail; providers without a stored entry are built-ins.
    const {
      readAdminProviderDetails,
      builtinProviderKeyName,
      isProviderModelServerConnected,
    } = await import('../provider-discovery');
    const admin = await readAdminProviderDetails();
    const hasLocalProvider = info.providers.some((provider) => provider.name === 'local');
    const localConnected = hasLocalProvider
      ? await isProviderModelServerConnected('local')
      : undefined;
    return info.providers.map((p) => {
      const detail = admin.get(p.name);
      return {
        name: p.name,
        ready: readySet.has(p.name),
        // Older runners (pre-v7) omit `enabled` — treat absent as enabled.
        enabled: p.enabled !== false,
        active: info.activeProvider === p.name,
        ...(p.name === 'local' && localConnected !== undefined
          ? { connected: localConnected }
          : {}),
        authKind: p.authKind,
        kind: detail ? ('admin' as const) : ('builtin' as const),
        keyName: detail?.keyName ?? builtinProviderKeyName(p.name),
        // Surface the reasoning capability so the Configure sheet can show the
        // effort selector only where it's honored. The runner's model catalog
        // is the source of truth (the desktop never sees raw ModelDescriptors);
        // a provider supports it when ANY of its models advertises it.
        supportsReasoning: p.models.some((m) => m.supportsReasoning === true),
        ...(p.agentName ? { agentName: p.agentName } : {}),
        ...(p.agentCli ? { agentCli: p.agentCli } : {}),
        ...(detail
          ? {
              baseURL: detail.baseURL,
              defaultModel: detail.defaultModel,
              modelIds: detail.modelIds,
            }
          : {}),
      };
    });
  });
  handle('settings.providerSetEnabled', async ({ workspaceId, name, enabled }) => {
    await mustRemote(pool, workspaceId).providerAdmin.setEnabled(name, enabled);
  });
  handle('settings.providerConfigure', async ({ workspaceId, name, patch }) => {
    await mustRemote(pool, workspaceId).providerAdmin.configure(name, patch);
  });
  handle('settings.providerRefreshReady', async (args) => {
    await mustRemote(pool, args?.workspaceId).providerAdmin.refreshReady();
  });
  handle('settings.setReasoning', async ({ workspaceId, effort }) => {
    // Session-scoped: maps onto the runner's `config.context.reasoning` (the
    // proven CLI path). Gated on runner protocol v9 client-side — a pre-v9
    // runner throws a clear "update the CLI" error rather than method-not-found.
    await mustRemote(pool, workspaceId).providerAdmin.setReasoning(effort);
  });
  handle('settings.setFast', async ({ workspaceId, enabled }) => {
    await mustRemote(pool, workspaceId).providerAdmin.setFast(enabled);
  });
  handle('settings.modelDefaults', async () => {
    const { loadModelDefaults } = await import('@moxxy/config');
    return loadModelDefaults();
  });
  handle('settings.setModelDefaults', async (change) => {
    // Written to the config, not sent to a runner: a new conversation reads it when it starts.
    const { setModelDefaults } = await import('@moxxy/config');
    await setModelDefaults(change);
  });
  registerMcpSetupHandlers(pool);
  handle('settings.mcpSources', (args) => mustRemote(pool, args?.workspaceId).mcpAdmin.sources());
  handle('settings.mcpSetSource', ({ workspaceId, name, source }) => mustRemote(pool, workspaceId).mcpAdmin.setSource(name, source));
  handle('settings.mcpTestServer', ({ workspaceId, name }) => mustRemote(pool, workspaceId).mcpAdmin.testServer(name));
  handle('settings.mcpAddServers', async ({ workspaceId, text }) => {
    const { addPastedMcpServers } = await import('../mcp-paste');
    const admin = mustRemote(pool, workspaceId).mcpAdmin;
    return addPastedMcpServers(text, {
      setSecret: (name, value) => getInProcessPlugins().vault.setShared(name, value),
      addServer: (entry) => admin.addServer(entry),
    });
  });
  handle('settings.mcpServers', async (args) => {
    const session = mustSession(pool, args?.workspaceId);
    if (!session.mcpAdmin) return [];
    return await session.mcpAdmin.listServers();
  });
  handle('settings.mcpToggle', async ({ workspaceId, name, enabled }) => {
    const session = mustSession(pool, workspaceId);
    if (!session.mcpAdmin) throw new Error('mcp admin not available');
    if (enabled) await session.mcpAdmin.enableAndAttach(name);
    else await session.mcpAdmin.detach(name);
  });
  handle('settings.skills', async (args) => {
    const [{ listSkills }, { loadSkillHomeFolders }] = await Promise.all([import('../skills'), import('@moxxy/config')]);
    const [workspaceCwd, includeHomeFolders] = await Promise.all([deps.workspaceCwd?.(args?.workspaceId), loadSkillHomeFolders()]);
    return listSkills({ ...(workspaceCwd ? { workspaceCwd } : {}), includeHomeFolders });
  });
  handle('settings.skillHomeFolders', async () => {
    const { loadSkillHomeFolders } = await import('@moxxy/config');
    return loadSkillHomeFolders();
  });
  handle('settings.setSkillHomeFolders', async ({ enabled }) => {
    const { setSkillHomeFolders } = await import('@moxxy/config');
    await setSkillHomeFolders(enabled);
    // The runner reads its skill folders when it starts.
    const restart = deps.restartRunners ?? (async () => void (await Promise.all(pool.list().map(({ supervisor }) => supervisor.restart()))));
    await restart();
  });
  handle('settings.readSkill', async ({ name, source, scope, workspaceId }) => {
    const { readSkill } = await import('../skills');
    const workspaceCwd = scope === 'workspace' ? await deps.workspaceCwd?.(workspaceId) : undefined;
    if (scope === 'workspace' && !workspaceCwd) throw new Error('no workspace is open');
    return readSkill(name, { ...(source ? { source } : {}), ...(workspaceCwd ? { workspaceCwd } : {}) });
  });
  handle('settings.writeSkill', async ({ name, body }) => {
    const { writeSkill } = await import('../skills');
    await writeSkill(name, body);
  });
  handle('settings.deleteSkill', async ({ name }) => {
    const { deleteSkill } = await import('../skills');
    await deleteSkill(name);
  });
}
