import type { Session } from '@moxxy/core';

/**
 * Ask every registered provider whether its credentials resolve (vault keys,
 * env, an agent's own sign-in) and put the answer on the session: the ready
 * set model pickers read, and the `auth:provider:<name>` requirement plugins
 * can ask for. One at a time, as each agent's check starts its CLI. The active
 * provider works by definition. A session without a credential resolver has
 * nothing to ask with, so it is left as it is.
 */
export async function refreshProviderReadiness(session: Session): Promise<void> {
  const resolver = session.credentialResolver;
  if (!resolver) return;
  const ready = new Set<string>();
  const active = session.providers.getActiveName();
  for (const { name } of session.providers.list()) {
    try {
      if (name !== active) await resolver(name);
      ready.add(name);
      session.requirements.setRuntime(`auth:provider:${name}`, 'ready');
    } catch {
      // Not signed in: left out.
      session.requirements.clearRuntime(`auth:provider:${name}`);
    }
  }
  session.readyProviders = ready;
}
