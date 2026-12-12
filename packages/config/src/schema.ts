import { z } from 'zod/v3';
import { pluginSettingsSchema } from './plugin-settings-schema.js';
import { pluginsTreeSchema } from './plugins-tree-schema.js';

export const watcherModeSchema = z.enum(['auto', 'manual', 'off']);

/**
 * One rule in a config-supplied permission policy.
 *
 * `inputMatches` is an UNANCHORED regex (the long-standing contract of the
 * policy file, never silently anchored). `inputPathPrefix` and `inputGlob` are
 * anchored alternatives, and an organisation's policy should prefer them: the
 * obvious `{ Read: { path: '/etc' } }` reads like "under /etc" but as a regex
 * means "contains /etc anywhere", which over-blocks as a deny and over-grants
 * as an allow.
 */
export const permissionRuleSchema = z.object({
  name: z.string(),
  inputMatches: z.record(z.string(), z.string()).optional(),
  inputPathPrefix: z.record(z.string(), z.string()).optional(),
  inputGlob: z.record(z.string(), z.string()).optional(),
  reason: z.string().optional(),
});

export const permissionsConfigSchema = z.object({
  policyPath: z.string().optional(),
  /**
   * Rules applied as an IMMUTABLE layer above `~/.moxxy/permissions.json`.
   * Checked first, never written back, and never removable by an "allow
   * always" answer. Put them in the system scope with `permissions` in
   * `locked:` and they become policy a user cannot get rid of.
   */
  allow: z.array(permissionRuleSchema).optional(),
  deny: z.array(permissionRuleSchema).optional(),
});

/**
 * A signed policy bundle this host subscribes to.
 *
 * The public key is pinned HERE, in config the operator controls, and never
 * taken from the bundle or its host. A key served alongside the thing it
 * authenticates proves nothing: whoever can replace the bundle can replace the
 * key with it.
 */
export const policyBundleRefSchema = z.object({
  /** Expected bundle id. A signature proves who wrote it, not which one it is. */
  id: z.string().min(1),
  url: z.string().url(),
  /** SPKI PEM of the publisher's Ed25519 key. */
  publicKey: z.string().min(1),
});

export const policyConfigSchema = z.object({
  bundles: z.array(policyBundleRefSchema).max(32).optional(),
});

export type PolicyBundleRef = z.infer<typeof policyBundleRefSchema>;
export type PolicyConfig = z.infer<typeof policyConfigSchema>;

export const securityConfigSchema = z.object({
  /**
   * Master toggle. When omitted or false (the default), `@moxxy/plugin-security`
   * is a no-op even if registered — every tool runs exactly as it does
   * without the plugin. Per-tool `isolation: { ... }` declarations
   * remain as documentation but are not enforced. Optional so a partial
   * `security:` block (e.g. only `isolator`) validates and config_set can
   * write one field at a time; consumers default it to false.
   */
  enabled: z.boolean().optional(),
  // The default isolator now lives in the unified tree at
  // `plugins.isolator.default` (a registry kind like any other); it is no
  // longer a bespoke `security.isolator` key.
  /**
   * Per-tool isolator overrides keyed by tool name. e.g.
   * `{ bash: 'subprocess', memory_save: 'none' }`. Falls back to the
   * default isolator above when a tool isn't listed.
   */
  perTool: z.record(z.string(), z.string()).optional(),
  /**
   * Per-plugin isolator overrides keyed by plugin name. Applies to
   * every tool the plugin contributes unless overridden in `perTool`.
   */
  perPlugin: z.record(z.string(), z.string()).optional(),
  /**
   * When true, tools without a declared `isolation` field are denied
   * outright (instead of falling through to the default isolator).
   * Useful for hardening once every in-use tool has been audited.
   */
  requireDeclaration: z.boolean().optional(),
  /**
   * The requireDeclaration ratchet for THIRD-PARTY plugins only — packages
   * outside the trusted `@moxxy/` scope. Applies when a tool has no
   * `isolation` declaration and the global `requireDeclaration` above did
   * not already deny it:
   * - 'off'     — third-party tools are treated like first-party ones.
   * - 'warn'    — grace mode (the default while `security.enabled`): the
   *               call runs, but a structured warning is logged once per
   *               tool per process.
   * - 'enforce' — the call is denied with a reason naming this flag.
   * Tools with no resolvable owning plugin (e.g. runtime-attached MCP
   * tools) are exempt — the npm-scope test is meaningless for them.
   * Consumed by `@moxxy/plugin-security`
   * (`SecurityPluginConfig.thirdPartyRequireDeclaration`).
   */
  thirdPartyRequireDeclaration: z.enum(['off', 'warn', 'enforce']).optional(),
  /**
   * Tighten the in-process input cap-check from best-effort to fail-closed.
   * By default the fs/net checks only inspect string values under a recognized
   * key name (`file`, `path`, `url`, …), so a path/URL carried by an
   * unrecognized field (`config`, `manifest`, `webhook`) is not checked. With
   * `strict: true`, any string value that is unambiguously an absolute path or a
   * bare http(s) URL is treated as in-scope-required regardless of key name, so
   * an unrecognized carrier fails closed. Consumed by `@moxxy/plugin-security`
   * (`SecurityPluginConfig.strict`); without this field the loader's schema would
   * silently strip a user's `security.strict: true` and the hardening would be
   * lost. Defaults to false at the consumer.
   */
  strict: z.boolean().optional(),
});

/**
 * Outbound network settings. Node's global `fetch` ignores `HTTPS_PROXY`, so
 * without this every provider call fails on a network that requires a proxy.
 */
export const networkConfigSchema = z
  .object({
    /**
     * `'env'` (the default) reads `http_proxy` / `https_proxy` / `no_proxy`
     * from the environment. `'off'` forces direct connections even when those
     * are set. A URL forces that proxy regardless of the environment, which is
     * what a managed workstation wants so a user cannot unset it by clearing
     * their shell profile.
     */
    proxy: z.union([z.enum(['env', 'off']), z.string().url()]).optional(),
    /** Bypass rules applied to `proxy`, same syntax as `NO_PROXY`. Merged with
     *  the environment's `no_proxy` rather than replacing it. */
    noProxy: z.string().optional(),
  })
  .strict();

/**
 * The audit trail: a tamper-evident record of what was done and for whom,
 * distinct from the event log (which is the conversation).
 */
export const auditConfigSchema = z
  .object({
    /** Off by default: an audit trail is a deliberate operator choice, and a
     *  trail nobody asked for is just another file holding sensitive data. */
    enabled: z.boolean().optional(),
    /** Active sink name. Defaults to the protected local floor. */
    sink: z.string().optional(),
    /**
     * Record prompt TEXT rather than only its length and SHA-256. Off by
     * default: the trail proves what was done, and prompts carry business
     * content that has no reason to leave the machine. The hash is recorded
     * either way, so a given prompt can still be PROVEN to be the audited one.
     */
    includePromptText: z.boolean().optional(),
    /** Delete local audit files older than this. Unset keeps them forever,
     *  which is its own compliance problem. */
    retentionDays: z.number().int().positive().optional(),
    /**
     * Ship the local trail to a central collector.
     *
     * ADDITIVE, never a replacement. The hash-chained local file stays the
     * system of record and is what the exporter reads from, so a collector
     * being unreachable delays central visibility instead of losing records.
     * Configuring an export does not weaken `sink`.
     */
    export: z
      .object({
        /** Registered exporter name. 'otlp' is built in. */
        exporter: z.string().default('otlp'),
        endpoint: z.string().url(),
        /** Static headers, e.g. authorization. Supports ${vault:KEY}. */
        headers: z.record(z.string(), z.string()).optional(),
        batchSize: z.number().int().positive().max(10_000).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

/** Secret-vault behaviour. */
export const vaultConfigSchema = z
  .object({
    /**
     * Demand a human-chosen passphrase instead of generating a key.
     *
     * Off by default. A passphrase is a genuine increase in protection, but
     * making it mandatory turned first run into a hard stop on any host without
     * an OS keychain (a container, a headless box, CI). An operator who wants
     * the stronger posture sets this and can lock it from the system scope.
     */
    requirePassphrase: z.boolean().optional(),
  })
  .strict();

export const embeddingsConfigSchema = z.object({
  /**
   * 'tfidf' (default, zero deps) | 'openai' (text-embedding-3-*)
   * | 'transformers' (local, @huggingface/transformers) | 'none' (disable).
   * Optional so a partial `embeddings:` block (e.g. only `model`) validates and
   * config_set can write one field at a time; consumers default it to 'tfidf'.
   */
  provider: z.enum(['tfidf', 'openai', 'transformers', 'none']).optional(),
  model: z.string().optional(),
  dimensions: z.number().int().positive().optional(),
  apiKey: z.string().optional(),
  batchSize: z.number().int().positive().optional(),
  cacheDir: z.string().optional(),
  /** Persist computed embeddings to ~/.moxxy/memory/.embeddings.json. */
  persistIndex: z.boolean().optional(),
});

/**
 * Turn-boundary elision settings (context-on-demand). Off-by-floor safety:
 * `keepRecentTurns` never drops below 2 and elision is skipped while the
 * context is under `minContextRatioToElide` full.
 */
export const elisionConfigSchema = z.object({
  enabled: z.boolean().optional(),
  keepRecentTurns: z.number().int().min(2).optional(),
  minContextRatioToElide: z.number().min(0).max(1).optional(),
  /** Also collapse old user/assistant text turns (not just bulky tool results). */
  elideConversational: z.boolean().optional(),
  /** Auto-disable conversational elision after this many `recall({seq})` calls. */
  conversationalRecallThreshold: z.number().int().positive().optional(),
  maxRecallBytes: z.number().int().positive().optional(),
  neverElideTools: z.array(z.string()).optional(),
});

/** Context-window / token-efficiency settings. */
export const contextConfigSchema = z.object({
  /** Master switch for prompt caching. Default true (lossless). */
  caching: z.boolean().optional(),
  // The active CacheStrategy now lives at `plugins.cacheStrategy.default`.
  elision: elisionConfigSchema.optional(),
  /** Lazy tool loading: send only core + loaded tool schemas, index the rest. Unset = on above 200 tools. */
  lazyTools: z.boolean().optional(),
  /**
   * The reminder at the end of a turn that ended on a step that did not get
   * done: take another way, or say what stops you. Asked once a turn. Unset = on.
   */
  unfinishedStepCheck: z.boolean().optional(),
  /**
   * Reasoning/thinking preview. `true` enables it at the model's default depth;
   * `{ effort }` sets the depth. Honored only by providers/models that support
   * reasoning (Anthropic adaptive thinking, OpenAI/Codex reasoning). Default off.
   */
  reasoning: z
    .union([z.boolean(), z.object({ effort: z.enum(['low', 'medium', 'high', 'xhigh']).optional() })])
    .optional(),
  /** Ask the provider for its faster, pricier tier (OpenAI fast mode) on models that offer it. Default off. */
  fast: z.boolean().optional(),
  /**
   * Stuck-loop guard tuning. The guard bails a turn early when the model keeps
   * making the same tool call; `maxIterations` is the hard backstop. Raise the
   * thresholds if legitimately-repeated work is being cut short, or set
   * `enabled: false` to disable the guard and rely on `maxIterations` alone.
   */
  loopGuard: z
    .object({
      enabled: z.boolean().optional(),
      windowSize: z.number().int().positive().optional(),
      repeatThreshold: z.number().int().positive().optional(),
      nearWindowSize: z.number().int().positive().optional(),
      nearThreshold: z.number().int().positive().optional(),
    })
    .strict()
    .optional(),
});

/** Settings governing how config itself is loaded. */
export const configLoadingSchema = z
  .object({
    /**
     * Whether `moxxy.config.{ts,js,mjs,cjs}` may be EXECUTED. Those files are
     * code, run with the user's full privileges before the permission engine or
     * any isolator exists. Default true (with trust-on-first-use consent); a
     * managed host sets false so only YAML data is ever loaded.
     */
    allowExecutable: z.boolean().optional(),
  })
  .strict();

export const moxxyConfigSchema = z.object({
  /**
   * Dot-paths this layer pins, e.g. `['security.enabled', 'network.proxy']`.
   * Honored ONLY from the system scope: every listed path is stripped from the
   * user, project, and explicit layers before merging, so a managed setting
   * cannot be turned off further down. Ignored anywhere else, since a user
   * config locking keys against itself is meaningless.
   */
  locked: z.array(z.string()).optional(),
  config: configLoadingSchema.optional(),
  /**
   * The unified plugins manifest — the single source of truth for what's
   * installed/enabled (`plugins.packages`) and the active default per category
   * (`plugins.<category>.default`). Replaces the legacy flat
   * provider/mode/compactor/workflowExecutor keys, the old `plugins:` map, and
   * `preferences.json`.
   */
  plugins: pluginsTreeSchema.optional(),
  context: contextConfigSchema.optional(),
  systemPrompt: z.string().optional(),
  maxIterations: z.number().int().positive().optional(),
  hookTimeoutMs: z.number().int().positive().optional(),
  watcher: watcherModeSchema.optional(),
  skills: z
    .object({
      projectDir: z.string().optional(),
      userDir: z.string().optional(),
      extraDirs: z.array(z.string()).optional(),
      /** Also load `~/.claude/skills` and `~/.agents/skills` (the Claude Code and Codex home folders). Off by default. */
      includeHomeFolders: z.boolean().optional(),
    })
    .optional(),
  security: securityConfigSchema.optional(),
  network: networkConfigSchema.optional(),
  audit: auditConfigSchema.optional(),
  vault: vaultConfigSchema.optional(),
  channels: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
  permissions: permissionsConfigSchema.optional(),
  policy: policyConfigSchema.optional(),
  env: z.record(z.string(), z.string()).optional(),
  /** TUI presentation preferences (read at TUI boot; edited via /settings). */
  tui: z
    .object({
      /** `mono` drops color like NO_COLOR; `default` is the standard palette. */
      theme: z.enum(['default', 'mono']).optional(),
      /** Hide the footer key-hint row when false. */
      hints: z.boolean().optional(),
      /**
       * Vertical breathing room in the transcript. `compact` drops the blank
       * line between entries, which is what a short split pane needs: on 24
       * rows, half the screen is otherwise separator.
       */
      density: z.enum(['comfortable', 'compact']).optional(),
      /**
       * Ctrl+<letter> overrides for the input-editor command hotkeys. Values
       * are single letters; unknown/conflicting letters are ignored at boot.
       */
      keys: z
        .object({
          forceSend: z.string().length(1).optional(),
          dropQueued: z.string().length(1).optional(),
          toggleTools: z.string().length(1).optional(),
        })
        .strict()
        .optional(),
    })
    .strict()
    .optional(),
});

export type MoxxyConfig = z.infer<typeof moxxyConfigSchema>;
export type ContextConfig = z.infer<typeof contextConfigSchema>;
export type ElisionConfig = z.infer<typeof elisionConfigSchema>;
export type WatcherMode = z.infer<typeof watcherModeSchema>;
export type PermissionsConfig = z.infer<typeof permissionsConfigSchema>;
export type NetworkConfig = z.infer<typeof networkConfigSchema>;
export type AuditConfig = z.infer<typeof auditConfigSchema>;
export type VaultConfig = z.infer<typeof vaultConfigSchema>;
export type EmbeddingsConfig = z.infer<typeof embeddingsConfigSchema>;
export type SecurityConfig = z.infer<typeof securityConfigSchema>;

// `pluginSettingsSchema` is defined in ./plugin-settings-schema and re-exported
// here for back-references; `PluginSettings` lives there too.
export { pluginSettingsSchema };
export type { PluginSettings } from './plugin-settings-schema.js';
