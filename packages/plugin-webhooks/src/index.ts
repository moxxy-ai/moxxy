import { definePlugin, type Plugin } from '@moxxy/sdk';
import {
  defaultWebhookConfigFile,
  isLoopbackHost,
  WebhookConfigStore,
  type WebhookConfig,
  type WebhookConfigStoreOptions,
  webhookConfigSchema,
} from './config.js';
import { DeliveryDedupeCache } from './dedupe.js';
import {
  defaultWebhookInboxDir,
  WebhookDispatcher,
  type InboxOptions,
  type WebhookDispatcherOptions,
  type WebhookFireOutcome,
  type WebhookPromptResult,
  type WebhookPromptRunner,
  type WebhookRouteOutcome,
} from './runner.js';
import {
  defaultWebhookQueueDir,
  WebhookDeliveryQueue,
  type QueuedDelivery,
} from './queue.js';
import { WebhookDrainPoller, type WebhookDrainPollerOptions } from './drain.js';
import {
  WebhookServer,
  type WebhookServerHandle,
  type WebhookServerOptions,
} from './server.js';
import {
  defaultWebhooksFile,
  WebhookStore,
  webhookTriggerSchema,
  verificationSchema,
  filterSchema,
  filterRuleSchema,
  type FilterRule,
  type WebhookFilter,
  type WebhookStoreLogger,
  type WebhookStoreOptions,
  type WebhookTrigger,
  type WebhookVerification,
} from './store.js';
import { shouldFire, type FilterInput } from './filter.js';
import { RateLimiter, type RateLimitOptions } from './rate-limit.js';
import { describeTrigger, redactVerification } from './describe.js';
import { renderPrompt, type TemplateContext } from './template.js';
import {
  startTunnel,
  WEBHOOK_TUNNEL_LABEL,
  type RunningTunnel,
  type TunnelStartOptions,
} from './tunnel.js';
import { buildWebhookTools, defaultWebhookSecretsDir, type WebhooksToolDeps } from './tools.js';
import { idempotencyKey, verifyDelivery, type VerificationInput, type VerificationResult } from './verify.js';

export {
  // Stores
  WebhookStore,
  WebhookConfigStore,
  defaultWebhooksFile,
  defaultWebhookConfigFile,
  webhookTriggerSchema,
  verificationSchema,
  filterSchema,
  filterRuleSchema,
  webhookConfigSchema,
  shouldFire,
  describeTrigger,
  redactVerification,
  // Runtime
  WebhookDispatcher,
  WebhookServer,
  WebhookDeliveryQueue,
  WebhookDrainPoller,
  DeliveryDedupeCache,
  RateLimiter,
  defaultWebhookInboxDir,
  defaultWebhookQueueDir,
  // Verification + templating
  verifyDelivery,
  idempotencyKey,
  renderPrompt,
  // Tunnel
  startTunnel,
  WEBHOOK_TUNNEL_LABEL,
  // Tools
  buildWebhookTools,
  defaultWebhookSecretsDir,
  type WebhookTrigger,
  type WebhookVerification,
  type WebhookFilter,
  type FilterRule,
  type FilterInput,
  type WebhookConfig,
  type WebhookConfigStoreOptions,
  type WebhookStoreLogger,
  type WebhookStoreOptions,
  type WebhookDispatcherOptions,
  type WebhookRouteOutcome,
  type WebhookServerOptions,
  type WebhookServerHandle,
  type WebhookDrainPollerOptions,
  type QueuedDelivery,
  type WebhookPromptRunner,
  type WebhookPromptResult,
  type WebhookFireOutcome,
  type InboxOptions,
  type TemplateContext,
  type VerificationInput,
  type VerificationResult,
  type RunningTunnel,
  type TunnelStartOptions,
  type WebhooksToolDeps,
  type RateLimitOptions,
};

export interface BuildWebhooksPluginOptions {
  /** Persistent trigger store. Default: `~/.moxxy/webhooks.json`. */
  readonly store?: WebhookStore;
  /** Persistent host config (listener + public URL). Default: `~/.moxxy/webhooks-config.json`. */
  readonly config?: WebhookConfigStore;
  /**
   * Bootstrap-provided runner that executes prompts in a session.
   * Required — without it, deliveries land but nothing fires.
   */
  readonly runner: WebhookPromptRunner;
  readonly inbox?: InboxOptions;
  readonly logger?: {
    info?(msg: string, meta?: Record<string, unknown>): void;
    warn?(msg: string, meta?: Record<string, unknown>): void;
    error?(msg: string, meta?: Record<string, unknown>): void;
  };
  /** Notification hook fired after every delivery. */
  readonly onFired?: (trigger: WebhookTrigger, outcome: WebhookFireOutcome) => void;
  /** Override listener binding (otherwise read from config). */
  readonly listenerOverride?: { readonly host?: string; readonly port?: number };
  /** Max accepted body size (bytes). Default 1MB. */
  readonly maxBodyBytes?: number;
  /**
   * Sustained requests/second admitted per trigger before verify/parse work.
   * Default 20/s. 0 or negative disables admission control (not recommended on
   * a non-loopback bind).
   */
  readonly ratePerSec?: number;
  /**
   * This runner's session identity (`MOXXY_SESSION_ID`). With several runners
   * sharing the listener port, this is how a delivery reaches the runner that
   * created the trigger: deliveries for triggers owned by ANOTHER runner are
   * handed off via the shared queue, and a per-runner drain poller fires the
   * records addressed to THIS id. Undefined → single-process behavior (every
   * delivery fires in-process, no queue/drain).
   */
  readonly ownerSessionId?: string;
  /** Shared delivery queue. Defaults to one at `~/.moxxy/webhooks/queue/`. */
  readonly queue?: WebhookDeliveryQueue;
  /** Drain poll cadence in ms (multi-runner only). Default 1500ms. */
  readonly drainIntervalMs?: number;
  /** Aborted when this process ends: from then on queued deliveries wait for the chat's next process. */
  readonly signal?: AbortSignal;
  /**
   * Re-open the proxy tunnel on boot when the stored public URL came from the
   * proxy (`publicUrlSource: 'proxy'`). Default true. The tunnel only lives in
   * memory, so without this a restart leaves the saved URL pointing at nothing —
   * the GitHub-side "delivery timed out" symptom. Only the runner that wins the
   * listener bind restores it (so the N runners don't collide on the one relay
   * subdomain). Set false to keep the legacy manual-only behavior (tests).
   */
  readonly restoreTunnelOnBoot?: boolean;
}

export interface BuiltWebhooksPlugin {
  readonly plugin: Plugin;
  readonly store: WebhookStore;
  readonly config: WebhookConfigStore;
  readonly dispatcher: WebhookDispatcher;
  /** Set after onInit fires; null before listener boots and after shutdown. */
  readonly getServer: () => WebhookServerHandle | null;
  /** Stop any running tunnel started via the agent's `webhook_tunnel_start` tool. */
  readonly stopTunnel: () => Promise<void>;
  /** Stop the listener and any running tunnel. Idempotent. Use this when an
   *  embedder wants to disable webhooks without unloading the plugin. */
  readonly stop: () => Promise<void>;
}

/**
 * Build the webhooks plugin. Lifecycle:
 *   - `onInit`  — loads config, starts the HTTP listener.
 *   - `onShutdown` — stops the listener and any running tunnel.
 *
 * Tools are registered eagerly so they're callable from the very first
 * turn (e.g. `webhook_setup_guide` works before the listener is fully
 * up). The dispatcher is constructed eagerly too so `webhook_test` can
 * fire synthetic deliveries without a network round-trip.
 *
 * Programmatic API: pass `store` / `config` to point at custom paths
 * (great for embedding moxxy in another binary with its own profile
 * directory). The returned `getServer`/`stopTunnel` give hosts that
 * embed moxxy a clean shutdown hook beyond what `onShutdown` provides.
 */
export function buildWebhooksPlugin(opts: BuildWebhooksPluginOptions): BuiltWebhooksPlugin {
  const store = opts.store ?? new WebhookStore(opts.logger ? { logger: opts.logger } : {});
  const config = opts.config ?? new WebhookConfigStore();
  const queue = opts.queue ?? new WebhookDeliveryQueue();
  const dispatcher = new WebhookDispatcher({
    store,
    runner: opts.runner,
    queue,
    ...(opts.ownerSessionId !== undefined ? { ownerSessionId: opts.ownerSessionId } : {}),
    ...(opts.inbox ? { inbox: opts.inbox } : {}),
    ...(opts.logger ? { logger: opts.logger } : {}),
    ...(opts.onFired ? { onFired: opts.onFired } : {}),
  });

  const tunnelHandle: { current: RunningTunnel | null } = { current: null };
  let serverInstance: WebhookServer | null = null;
  let serverHandle: WebhookServerHandle | null = null;
  // A runner only drains deliveries addressed to its own session id, so the
  // drain poller only exists in the multi-runner case (an owner id is set).
  // Single-process CLI fires every delivery in-process — nothing to drain.
  const drain: WebhookDrainPoller | null = opts.ownerSessionId
    ? new WebhookDrainPoller({
        queue,
        store,
        dispatcher,
        ownerSessionId: opts.ownerSessionId,
        ...(opts.drainIntervalMs !== undefined ? { intervalMs: opts.drainIntervalMs } : {}),
        ...(opts.signal ? { signal: opts.signal } : {}),
        ...(opts.logger ? { logger: opts.logger } : {}),
      })
    : null;

  const tools = buildWebhookTools({
    store,
    config,
    dispatcher,
    tunnelHandle,
    ...(opts.ownerSessionId !== undefined ? { ownerSessionId: opts.ownerSessionId } : {}),
  });

  const plugin = definePlugin({
    name: '@moxxy/plugin-webhooks',
    version: '0.0.0',
    tools,
    hooks: {
      onInit: async () => {
        const cfg = await config.get();
        const host = opts.listenerOverride?.host ?? cfg.host;
        const port = opts.listenerOverride?.port ?? cfg.port;
        if (!isLoopbackHost(host)) {
          // Surface the open-auth triggers if the store is readable, but never
          // let a warning-path store read abort listener init (the delivery
          // path already handles an unreadable store on its own).
          let openAuth: WebhookTrigger[] = [];
          try {
            openAuth = (await store.list()).filter(
              (t) => t.enabled && t.verification.type === 'none',
            );
          } catch {
            /* fall back to the generic warning below */
          }
          const logger = opts.logger;
          if (logger?.warn) {
            logger.warn(
              'webhooks: binding a NON-LOOPBACK host — the unauthenticated POST surface is ' +
                'reachable from other machines on the network',
              {
                host,
                port,
                ...(openAuth.length > 0
                  ? {
                      unauthenticatedTriggers: openAuth.map((t) => t.name),
                      severity: 'critical: any host on the network can fire these triggers',
                    }
                  : {}),
              },
            );
          }
        }
        serverInstance = new WebhookServer({
          host,
          port,
          store,
          dispatcher,
          ...(opts.logger ? { logger: opts.logger } : {}),
          ...(opts.maxBodyBytes !== undefined ? { maxBodyBytes: opts.maxBodyBytes } : {}),
          ...(opts.ratePerSec !== undefined ? { ratePerSec: opts.ratePerSec } : {}),
        });
        try {
          serverHandle = await serverInstance.start();
        } catch (err) {
          // Port in use is the most common failure — and the EXPECTED one for
          // every runner except the one that wins the shared listener port. Log
          // and carry on: this runner still drains its own handed-off deliveries
          // below. The agent can surface a genuine failure via webhook_status.
          const logger = opts.logger;
          if (logger?.warn) {
            logger.warn('webhooks: listener failed to start', {
              err: err instanceof Error ? err.message : String(err),
              host,
              port,
            });
          }
          serverInstance = null;
        }

        // The drain poller runs in EVERY runner: the runners that did NOT win the
        // listener port are exactly the ones that own triggers whose deliveries
        // arrive at the winner and get handed off here for them to fire.
        drain?.start();

        // Only the runner that won the listener bind owns the public edge, so
        // only it (re)opens the proxy tunnel — otherwise the N runners would all
        // dial the relay under the one keypair-derived subdomain and fight over
        // it. Restoring on boot is what fixes the "saved URL but delivery times
        // out" symptom after a restart (the tunnel only ever lived in memory).
        if (
          serverHandle &&
          opts.restoreTunnelOnBoot !== false &&
          !tunnelHandle.current &&
          cfg.publicUrl &&
          cfg.publicUrlSource === 'proxy'
        ) {
          void startTunnel({ host, port })
            .then((t) => {
              tunnelHandle.current = t;
              const logger = opts.logger;
              if (logger?.info) logger.info('webhooks: proxy tunnel restored on boot', { url: t.url });
            })
            .catch((err) => {
              const logger = opts.logger;
              if (logger?.warn) {
                logger.warn('webhooks: proxy tunnel restore failed', {
                  err: err instanceof Error ? err.message : String(err),
                });
              }
            });
        }
      },
      onShutdown: () => stopAll(),
      onIdleCheck: () => {
        // Nobody else takes the port over, so its holder receives the deliveries of every chat.
        if (serverHandle) return 'it listens for webhooks';
        if (tunnelHandle.current) return 'a webhook tunnel is open';
        return drain?.busy ? 'a webhook is being handled' : undefined;
      },
    },
  });

  async function stopAll(): Promise<void> {
    if (drain) {
      try { await drain.stop(); } catch { /* ignore */ }
    }
    if (serverInstance) {
      try { await serverInstance.stop(); } catch { /* ignore */ }
      serverInstance = null;
      serverHandle = null;
    }
    if (tunnelHandle.current) {
      try { await tunnelHandle.current.stop(); } catch { /* ignore */ }
      tunnelHandle.current = null;
    }
  }

  return {
    plugin,
    store,
    config,
    dispatcher,
    getServer: () => serverHandle,
    stopTunnel: async () => {
      if (tunnelHandle.current) {
        try { await tunnelHandle.current.stop(); } catch { /* ignore */ }
        tunnelHandle.current = null;
      }
    },
    stop: stopAll,
  };
}
