import { setCategoryDefault, setProviderEnabled } from '@moxxy/config';
import {
  providerCloseAgentSessionsParamsSchema,
  providerConfigureParamsSchema,
  providerSetActiveParamsSchema,
  providerSetEnabledParamsSchema,
} from '../protocol.js';
import { refreshProviderReadiness } from '../provider-readiness.js';
import type { HandlerContext } from './context.js';

export async function handleProviderSetActive(
  ctx: HandlerContext,
  raw: unknown,
): Promise<Record<string, never>> {
  const { session, broadcastInfo } = ctx;
  const { name, config } = providerSetActiveParamsSchema.parse(raw);
  // Mirror the in-process picker: resolve credentials (the CLI stashes a
  // resolver on the session at boot), drop any cached instance, re-activate.
  const resolver = session.credentialResolver;
  const cfg = config ?? (resolver ? await resolver(name) : {});
  const def = session.providers.list().find((p) => p.name === name);
  if (def) session.providers.replace(def);
  session.providers.setActive(name, cfg);
  // Persist the pick to the unified manifest (`plugins.provider.default` in
  // ~/.moxxy/config.yaml) so it survives to the NEXT freshly-spawned runner.
  // Without this, a remote client (e.g. the desktop) that switches provider
  // only mutates THIS runner's in-memory state — so spawning another runner
  // (the desktop spawns one `moxxy serve` per workspace) boots back on the
  // default provider. Best-effort: a read-only home must not fail the RPC, and
  // the writer's own mutex serializes against the disabled-provider write.
  // Await the best-effort attempt so an acknowledged activation is durable
  // before the desktop can immediately close or restart the runner.
  await setCategoryDefault('provider', name).catch(() => undefined);
  broadcastInfo();
  return {};
}

export async function handleProviderSetEnabled(
  ctx: HandlerContext,
  raw: unknown,
): Promise<Record<string, never>> {
  const { session, broadcastInfo } = ctx;
  const { name, enabled } = providerSetEnabledParamsSchema.parse(raw);
  if (!session.providers.list().some((p) => p.name === name)) {
    throw new Error(`Provider not registered: ${name}`);
  }
  // Throws when disabling the ACTIVE provider — surface that verbatim.
  session.providers.setEnabled(name, enabled);
  // Persist so the next boot's activation walk skips it (setup.ts seeds the
  // disabled set from `plugins.provider.items.<name>.enabled`). Single-field
  // atomic write under the config writer's own mutex; best-effort.
  void setProviderEnabled(name, enabled).catch(() => undefined);
  broadcastInfo();
  return {};
}

export async function handleProviderRefreshReady(
  ctx: HandlerContext,
): Promise<Record<string, never>> {
  const { session, prefsMutex, broadcastInfo } = ctx;
  // Re-probe every registered provider so a key the user just saved flips
  // readiness without a runner restart. Under a mutex: the probe awaits each
  // provider and then replaces the whole set, so of two overlapping ones (the
  // runner's first check and a key saved meanwhile) the slower could otherwise
  // put back its STALE answer (invariant #5).
  await prefsMutex.run(() => refreshProviderReadiness(session));
  broadcastInfo();
  return {};
}

export async function handleProviderConfigure(
  ctx: HandlerContext,
  raw: unknown,
): Promise<Record<string, never>> {
  const { session, broadcastInfo } = ctx;
  const { name, patch } = providerConfigureParamsSchema.parse(raw);
  const admin = session.providerAdmin;
  if (!admin) throw new Error('provider admin not supported on this runner');
  await admin.configure(name, patch as Parameters<typeof admin.configure>[1]);
  broadcastInfo();
  return {};
}

export async function handleProviderCloseAgentSessions(
  ctx: HandlerContext,
  raw: unknown,
): Promise<Record<string, never>> {
  const { name } = providerCloseAgentSessionsParamsSchema.parse(raw);
  await ctx.session.agentClis.closeSessions(name);
  return {};
}

export async function handleProviderCheckAgents(ctx: HandlerContext): Promise<Record<string, never>> {
  // The session's watch pushes info itself when a CLI changed.
  await ctx.session.agentClis.check({ refresh: true });
  return {};
}
