import type { Session } from '@moxxy/core';
import type { MoxxyConfig } from '@moxxy/config';
import type { VaultStore } from '@moxxy/plugin-vault';
import { MoxxyError, type CredentialResolver } from '@moxxy/sdk';
import { refreshProviderReadiness } from '@moxxy/runner';
import { resolveProviderCredentials } from '../provider-credentials.js';
import { providerDefault, providerItem, providerSlot } from './resolve-plugins-tree.js';
import { signInAtStart, type StartSignIn } from './start-sign-in.js';
import {
  RETIRED_PROVIDER_NO_CODEX,
  RETIRED_PROVIDER_NOTICE,
  RETIRED_PROVIDER,
  replaceRetiredProvider,
} from './retired-provider.js';
import type { BootStep } from './types.js';

type Logger = {
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
};

export type { CredentialResolver };

export interface ActivateProviderArgs {
  readonly session: Session;
  readonly config: MoxxyConfig;
  readonly vault: VaultStore;
  readonly providerConfig: Record<string, unknown>;
  readonly skipKeyPrompt: boolean;
  readonly skipProviderActivation?: boolean;
  readonly tolerateNoProvider?: boolean;
  readonly deferReadiness?: boolean;
  readonly onProgress?: (step: BootStep) => void;
  readonly progress: (step: BootStep) => void;
  readonly logger: Logger;
}

export interface ActivateProviderResult {
  readonly activated: { readonly name: string } | null;
  readonly credentialResolver: CredentialResolver;
  /** The config still named the retired ChatGPT sign-in, replaced at boot. */
  readonly retiredReplaced: boolean;
}

/**
 * Walk the configured primary + fallback providers, resolving
 * credentials and activating the first that works. Honors
 * `skipProviderActivation` (init flow), `tolerateNoProvider` (diagnostic
 * commands), and the TUI's progress callback for failure surfacing.
 *
 * Also installs `credentialResolver` + `readyProviders` on the session so
 * runtime provider switches can re-resolve credentials before calling
 * setActive. `deferReadiness` is for a caller that checks the other providers
 * itself, once it can already be used: it leaves `readyProviders` unset, and an
 * agent that takes too long to answer is activated before it has (see
 * {@link signInAtStart}). That agent did not refuse, so no fallback replaces it.
 */
export async function activateProvider(args: ActivateProviderArgs): Promise<ActivateProviderResult> {
  const { session, config, vault, providerConfig, skipKeyPrompt, logger, progress, onProgress } = args;

  const fallbacks = providerSlot(config).fallbacks ?? [];
  // Drop an unset primary (a fresh config has no provider until init/provision)
  // so the walk simply finds nothing → "continue without an active provider".
  const retired = replaceRetiredProvider([providerDefault(config), ...fallbacks].filter(
    (c): c is string => typeof c === 'string' && c.length > 0,
  ));
  const candidates = retired.candidates;
  const primaryProvider = candidates[0];
  if (retired.replaced) logger.warn(RETIRED_PROVIDER_NOTICE, { replacement: candidates.join(',') });
  // The caller may overlay boot-time options onto the primary item's config.
  // Every other path must still use that provider's own configured item rather
  // than silently falling back to environment/default values.
  const effectiveProviderConfig = (providerName: string): Record<string, unknown> => {
    const item = providerItem(config, providerName);
    const persisted = {
      ...(item.config ?? {}),
      ...(item.model ? { model: item.model } : {}),
    };
    const effective = providerName === primaryProvider && providerDefault(config) !== RETIRED_PROVIDER
      ? { ...persisted, ...providerConfig }
      : persisted;
    return effective;
  };

  let activated: (StartSignIn & { readonly name: string }) | null = null;
  let lastErr: unknown = null;

  if (args.skipProviderActivation) {
    logger.info('skipping provider activation (skipProviderActivation set)');
  } else {
    for (const [i, candidate] of candidates.entries()) {
      // A user-disabled provider (`plugins.provider.items.<name>.enabled:
      // false`, seeded into the registry before this walk) is never auto-activated —
      // fall through to the next candidate instead of failing on setActive.
      if (!session.providers.isEnabled(candidate)) {
        logger.warn('skipping disabled provider', { provider: candidate });
        continue;
      }
      // Only the FIRST candidate gets the interactive prompt — chaining
      // through fallbacks via prompts would be confusing.
      const interactive = i === 0 && !skipKeyPrompt && process.stdin.isTTY === true;
      try {
        const def = session.providers.list().find((provider) => provider.name === candidate);
        if (!def) throw new Error(`Provider "${candidate}" is not registered.`);
        const credentials = resolveProviderCredentials(def, vault, { cwd: session.cwd }, {
          providerConfig: effectiveProviderConfig(candidate),
          interactive,
        });
        activated = { name: candidate, ...(await signInAtStart(session, candidate, credentials, args.deferReadiness === true)) };
        break;
      } catch (err) {
        lastErr = err;
        logger.warn('provider key resolution failed; trying fallback', {
          provider: candidate,
          err: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  if (!activated) {
    // Read the real reason before the removal notice wraps it, so the notice
    // is said once and the reason (no Codex, no network, …) stays visible.
    const reason = lastErr instanceof Error ? lastErr.message : String(lastErr);
    const errMsg = retired.replaced ? `${RETIRED_PROVIDER_NO_CODEX} (${reason})` : reason;
    if (retired.replaced) {
      lastErr = new MoxxyError({ code: 'PROVIDER_NOT_CONFIGURED', message: errMsg, cause: lastErr });
    }
    if (args.tolerateNoProvider || args.skipProviderActivation) {
      logger.warn('no provider key resolvable; continuing without an active provider', {
        tried: candidates,
        err: errMsg,
      });
      progress({ kind: 'provider-failed', tried: candidates, error: errMsg });
    } else if (onProgress) {
      // Boot screen path: surface the failure to the UI instead of
      // throwing — the TUI's `phase === 'error'` branch shows it as a
      // checklist row + centered error block.
      progress({ kind: 'provider-failed', tried: candidates, error: errMsg });
      throw noProviderError(candidates, lastErr);
    } else {
      throw noProviderError(candidates, lastErr);
    }
  } else {
    activated.activate();
    if (!activated.answered) {
      logger.warn('starting before the agent has said whether it is signed in', { provider: activated.name });
    }
    if (activated.name !== primaryProvider) {
      logger.warn('using fallback provider', { primary: primaryProvider, active: activated.name });
    }
    progress({ kind: 'provider-activated', name: activated.name });
  }

  // Expose a credential resolver so runtime provider switches (TUI
  // /model picker, preference re-apply below) can re-resolve credentials
  // before calling setActive — otherwise the new provider gets
  // createClient({}) and OAuth-backed providers throw
  // "no credentials" on the next turn.
  const credentialResolver: CredentialResolver = async (providerName) => {
    const def = session.providers.list().find((provider) => provider.name === providerName);
    if (!def) throw new Error(`Provider "${providerName}" is not registered.`);
    return resolveProviderCredentials(def, vault, { cwd: session.cwd }, {
      interactive: false,
      providerConfig: effectiveProviderConfig(providerName),
    });
  };
  session.credentialResolver = credentialResolver;

  // Probe each registered provider for credential readiness so the TUI
  // /model picker can flag unconfigured ones. Non-interactive: a failure
  // leaves the provider out of the ready set.
  if (activated?.answered) session.requirements.setRuntime(`auth:provider:${activated.name}`, 'ready');
  if (!args.deferReadiness) await refreshProviderReadiness(session);

  return { activated, credentialResolver, retiredReplaced: retired.replaced };
}

function noProviderError(candidates: ReadonlyArray<string>, lastErr: unknown): MoxxyError {
  // If the last attempt already produced a structured error, preserve it —
  // it's almost always more specific than the "tried N providers" wrapper.
  if (MoxxyError.isMoxxyError(lastErr)) return lastErr;
  const errMsg = lastErr instanceof Error ? lastErr.message : String(lastErr);
  return new MoxxyError({
    code: 'PROVIDER_NOT_CONFIGURED',
    message: `No working provider credentials. Tried: ${candidates.join(', ')}.`,
    hint:
      'Run `moxxy onboard` in an interactive terminal, set the relevant API-key env var, ' +
      'or store the key in the vault. For OAuth providers, run `moxxy login <provider>`.',
    context: { tried: candidates.join(','), last_error: errMsg },
    cause: lastErr,
  });
}
