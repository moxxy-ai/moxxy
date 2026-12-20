import type { IconName } from '@moxxy/desktop-ui';
import { PROVIDER_KINDS } from './provider-kinds';

/** Something inside a section a person may look for by its own name. */
export interface SectionFind {
  readonly label: string;
  readonly keywords?: ReadonlyArray<string>;
}

export interface SettingsSection {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  /** The caption its row sits under in the index column. */
  readonly group: string;
  /** The view that lists it. */
  readonly view: 'settings' | 'extensions';
  /** Other words for the section itself. */
  readonly keywords: ReadonlyArray<string>;
  readonly finds: ReadonlyArray<SectionFind>;
}

/**
 * Every settings section, once: the index column, the pane and the command
 * palette all read this list, so a section cannot be listed in one of them and
 * be missing from another. `finds` names what is inside a section, for the
 * palette; a control added to a section is named here.
 */
export const SETTINGS_SECTIONS = [
  {
    id: 'providers',
    label: 'Providers',
    icon: 'agent',
    group: 'Agent',
    view: 'settings',
    keywords: ['model', 'models', 'llm', 'api key', 'openai', 'anthropic', 'claude', 'chatgpt', 'codex'],
    finds: [
      { label: 'Add provider', keywords: ['connect a model', 'new provider', 'sign in'] },
      {
        label: PROVIDER_KINDS.agents.title,
        keywords: [
          'coding agents',
          'sdk agents',
          'oauth',
          'agent connections',
          'claude code',
          'codex',
          'opencode',
          'google',
          'gemini',
          'antigravity',
          'install agy',
          'install claude',
          'install codex',
          'install opencode',
          'agent cli',
          'agent update',
          'update agent',
          'check for updates',
          'agent account',
        ],
      },
      { label: PROVIDER_KINDS.models.title, keywords: ['model providers', 'api models', 'api providers', 'api key', 'moxxy loop'] },
      {
        label: 'Default model',
        keywords: ['starting model', 'new conversation', 'reasoning effort', 'thinking', 'fast mode', 'fast tier'],
      },
    ],
  },
  {
    id: 'voice',
    label: 'Voice',
    icon: 'mic',
    group: 'Voice',
    view: 'settings',
    keywords: ['speech', 'tts', 'voice mode', 'read aloud'],
    finds: [
      { label: 'OpenAI API key', keywords: ['openai voice key', 'gpt-live key', 'transcription key'] },
      { label: 'Voice engine', keywords: ['voice mode', 'local', 'classic voice', 'voice conversation'] },
      {
        label: 'Dictation model',
        keywords: [
          'speech to text', 'transcription', 'local transcription', 'openai transcription', 'gpt-transcribe',
          'dictation', 'microphone',
        ],
      },
      { label: 'Parakeet', keywords: ['parakeet tdt', 'local dictation'] },
      { label: 'Whisper', keywords: ['whisper turbo', 'large-v3'] },
      { label: 'GPT-Live', keywords: ['openai voice', 'realtime'] },
      { label: 'Reading replies aloud', keywords: ['read aloud', 'speaker', 'spoken voice', 'reply voice'] },
      { label: 'Gemini Flash-Lite', keywords: ['gemini tts', 'google', 'cloud voice', 'gemini api key'] },
      { label: 'Supertonic 3', keywords: ['on-device voice', 'offline voice', 'local voice'] },
    ],
  },
  {
    id: 'jev',
    label: 'Jev',
    icon: 'monitor',
    group: 'Computer use',
    view: 'settings',
    keywords: ['computer use', 'typesafe', 'screen control'],
    finds: [{ label: 'Use Jev' }],
  },
  {
    id: 'vault',
    label: 'Vault',
    icon: 'lock',
    group: 'Trust',
    view: 'settings',
    keywords: ['secrets', 'keys', 'tokens', 'credentials', 'passwords'],
    finds: [{ label: 'Env Share', keywords: ['environment variables', 'store credential'] }],
  },
  {
    id: 'analytics',
    label: 'Analytics',
    icon: 'chart',
    group: 'Analytics',
    view: 'settings',
    keywords: ['privacy', 'telemetry', 'tracking', 'crash reports', 'bugs', 'error reports', 'data', 'opt out', 'consent'],
    finds: [
      { label: 'Error diagnostics', keywords: ['automatic error reports', 'crashes'] },
      { label: 'Report a bug', keywords: ['report a problem', 'send feedback'] },
      { label: 'Basic analytics', keywords: ['essential', 'basic analytics', 'usage statistics', 'turn off analytics'] },
      { label: 'Feature usage', keywords: ['optional', 'additional data', 'feature analytics'] },
    ],
  },
  {
    id: 'preferences',
    label: 'Preferences',
    icon: 'sliders',
    group: 'App',
    view: 'settings',
    keywords: ['general', 'app'],
    finds: [
      { label: 'Appearance', keywords: ['look'] },
      { label: 'Theme', keywords: ['dark', 'light', 'system', 'dark mode', 'light mode'] },
      { label: 'Notifications', keywords: ['alerts'] },
      { label: 'Sound', keywords: ['chime', 'ring', 'mute'] },
      { label: 'In-app toasts', keywords: ['toast', 'popup', 'in-app notification'] },
      { label: 'System notification', keywords: ['banner', 'desktop notification'] },
      { label: 'Update', keywords: ['version', 'about', 'upgrade', 'runner version', 'cli'] },
    ],
  },
  {
    id: 'mcp',
    label: 'MCP',
    icon: 'plug',
    group: 'Extend',
    view: 'extensions',
    keywords: ['mcp servers', 'model context protocol', 'connectors'],
    finds: [{ label: 'Add MCP server', keywords: ['Paste config', 'Describe the server'] }, { label: 'Source for new chats' }, { label: 'Test Moxxy entry' }],
  },
  {
    id: 'skills',
    label: 'Skills',
    icon: 'spark',
    group: 'Extend',
    view: 'extensions',
    keywords: ['prompts', 'instructions', 'markdown'],
    finds: [
      {
        label: 'Skills from Claude Code and Codex',
        keywords: ['.claude/skills', '.agents/skills', 'home skills', 'claude skills', 'codex skills', 'shared skills'],
      },
    ],
  },
] as const satisfies ReadonlyArray<SettingsSection>;

export type SettingsTab = (typeof SETTINGS_SECTIONS)[number]['id'];
export type SettingsScope = 'all' | SettingsSection['view'];

const SECTIONS: ReadonlyArray<SettingsSection & { readonly id: SettingsTab }> = SETTINGS_SECTIONS;

/** The sections a view lists, in order. */
export function sectionsIn(scope: SettingsScope): ReadonlyArray<SettingsSection & { readonly id: SettingsTab }> {
  return scope === 'all' ? SECTIONS : SECTIONS.filter((section) => section.view === scope);
}
