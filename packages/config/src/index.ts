export { defineConfig } from './define.js';
export {
  loadConfig,
  type ConfigLoadScope,
  type ConfigTrustPrompt,
  type LoadConfigOptions,
  type LoadedConfig,
} from './loader.js';
export {
  configTrustPath,
  hashConfigFile,
  isConfigTrusted,
  listTrustedConfigs,
  trustConfig,
  untrustConfig,
  type TrustEntry,
} from './config-trust.js';
export {
  lockedKeysOf,
  stripLockedKeys,
  systemConfigCandidates,
  type LockedOverride,
} from './system-scope.js';
export { mergeConfigs } from './merge.js';
export {
  buildConfigPlugin,
  type ConfigApplier,
  type ConfigApplyResult,
} from './plugin.js';
export {
  moxxyConfigSchema,
  pluginSettingsSchema,
  permissionsConfigSchema,
  embeddingsConfigSchema,
  securityConfigSchema,
  watcherModeSchema,
  type MoxxyConfig,
  type PluginSettings,
  type PermissionsConfig,
  type EmbeddingsConfig,
  type SecurityConfig,
  type WatcherMode,
} from './schema.js';
export {
  pluginsTreeSchema,
  providerSlotSchema,
  providerItemSchema,
  categorySlotSchema,
  PLUGIN_CATEGORY_KEYS,
  type PluginsTree,
  type ProviderSlot,
  type ProviderItem,
  type CategorySlot,
  type PluginCategoryKey,
} from './plugins-tree-schema.js';
// Comment-preserving writers for ~/.moxxy/config.yaml — the single store that
// replaced ~/.moxxy/preferences.json (runtime provider/mode/model/disabled).
export {
  applyInitConfig,
  clearCategoryDefault,
  clearPluginState,
  configuredModelId,
  defaultUserConfigPath,
  isPluginDisabled,
  loadActiveModel,
  loadActiveProvider,
  loadCategoryDefault,
  loadCategoryItemConfig,
  loadDisabledPackageNames,
  loadDisabledProviders,
  loadModelDefaults,
  loadSkillHomeFolders,
  loadProviderItems,
  removeProviderItem,
  replaceProviderName,
  setCategoryDefault,
  setCategoryItemConfig,
  setModelDefaults,
  setSkillHomeFolders,
  setPluginEnabled,
  setProviderEnabled,
  setProviderItemConfig,
  setProviderModel,
  type ModelDefaultEffort,
  type ModelDefaultsChange,
  type ProviderItemState,
  type StoredModelDefaults,
  type InitConfigSelections,
  type UserConfigOptions,
} from './user-config.js';

export {
  configWriteMutex,
  setConfigValue,
  type ConfigScope,
  type SetConfigValueOptions,
  type SetConfigValueResult,
} from './config-writer.js';

export {
  policyBundleSchema,
  verifyPolicyBundle,
  type PolicyBundle,
  type PolicyBundleRule,
  type PolicyBundleFailure,
  type PolicyBundleResult,
} from './policy-bundle.js';
export {
  loadPolicyBundles,
  PolicyLoadError,
  type LoadedPolicy,
  type LoadPolicyOptions,
  type PolicySourceRecord,
} from './policy-source.js';
export { policyBundleRefSchema, policyConfigSchema } from './schema.js';
export type { PolicyBundleRef, PolicyConfig } from './schema.js';

export {
  clearProviderMigrationNotice,
  readProviderMigrationNotice,
  recordProviderMigrationNotice,
  type ProviderMigrationNotice,
} from './provider-migration-notice.js';
