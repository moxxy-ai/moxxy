import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import {
  applyInitConfig,
  clearCategoryDefault,
  loadCategoryDefault,
  loadCategoryItemConfig,
  setCategoryDefault,
  loadDisabledProviders,
  loadActiveModel,
  loadModelDefaults,
  loadSkillHomeFolders,
  replaceProviderName,
  setCategoryItemConfig,
  setModelDefaults,
  setSkillHomeFolders,
  setPluginEnabled,
  setProviderEnabled,
} from './user-config.js';
import { moxxyConfigSchema } from './schema.js';
import { removeDir } from '@moxxy/vitest-preset/fs';

let tmp: string;
let configPath: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'mox-user-config-'));
  configPath = path.join(tmp, 'config.yaml');
});

afterEach(async () => {
  await removeDir(tmp);
});

async function readParsed(): Promise<Record<string, unknown>> {
  const raw = await fs.readFile(configPath, 'utf8');
  return parseYaml(raw) as Record<string, unknown>;
}

describe('category item configuration', () => {
  it('reads the persisted selected backend and treats missing config as unset', async () => {
    await expect(loadCategoryDefault('synthesizer', { configPath })).resolves.toBeNull();
    await setCategoryDefault('synthesizer', 'gemini-tts', { configPath });
    await expect(loadCategoryDefault('synthesizer', { configPath })).resolves.toBe('gemini-tts');
  });

  it('clears the selected backend but keeps its item options, and is a no-op when unset', async () => {
    await clearCategoryDefault('transcriber', { configPath });
    await expect(loadCategoryDefault('transcriber', { configPath })).resolves.toBeNull();

    await setCategoryDefault('transcriber', 'local-whisper', { configPath });
    await setCategoryItemConfig('transcriber', 'local-whisper', { language: 'pl' }, { configPath });
    await clearCategoryDefault('transcriber', { configPath });

    await expect(loadCategoryDefault('transcriber', { configPath })).resolves.toBeNull();
    expect(await readParsed()).toEqual({
      plugins: { transcriber: { items: { 'local-whisper': { language: 'pl' } } } },
    });
    await expect(clearCategoryDefault('not-a-category', { configPath }))
      .rejects.toThrow(/unknown plugin category/);
  });

  it('drops the emptied category when clearing its only setting', async () => {
    await setCategoryDefault('transcriber', 'local-whisper', { configPath });
    await setCategoryDefault('synthesizer', 'local-piper', { configPath });
    await clearCategoryDefault('transcriber', { configPath });
    expect(await readParsed()).toEqual({ plugins: { synthesizer: { default: 'local-piper' } } });
  });

  it('persists synthesizer options without replacing other category items', async () => {
    await setCategoryItemConfig('synthesizer', 'gemini-tts', { voice: 'Fola' }, { configPath });
    await setCategoryItemConfig('synthesizer', 'local-piper', { voice: 'en_US-amy-medium' }, { configPath });

    await expect(loadCategoryItemConfig('synthesizer', 'gemini-tts', { configPath }))
      .resolves.toEqual({ voice: 'Fola' });
    expect(await readParsed()).toMatchObject({
      plugins: {
        synthesizer: {
          items: {
            'gemini-tts': { voice: 'Fola' },
            'local-piper': { voice: 'en_US-amy-medium' },
          },
        },
      },
    });
  });

  it('merges options for one synthesizer and rejects unknown categories', async () => {
    await setCategoryItemConfig('synthesizer', 'gemini-tts', { voice: 'Fola' }, { configPath });
    await setCategoryItemConfig('synthesizer', 'gemini-tts', { rate: 1.1 }, { configPath });
    await expect(loadCategoryItemConfig('synthesizer', 'gemini-tts', { configPath }))
      .resolves.toEqual({ voice: 'Fola', rate: 1.1 });
    await expect(setCategoryItemConfig('not-a-category', 'x', {}, { configPath }))
      .rejects.toThrow(/unknown plugin category/);
  });
});

describe('applyInitConfig', () => {
  it('writes the unified plugins tree the clean-slate schema reads', async () => {
    const written = await applyInitConfig(
      { provider: 'anthropic', model: 'claude-sonnet-4-6', mode: 'goal', embedder: 'openai' },
      { configPath },
    );
    expect(written).toBe(configPath);

    const parsed = await readParsed();
    expect(parsed).toMatchObject({
      plugins: {
        provider: { default: 'anthropic', items: { anthropic: { model: 'claude-sonnet-4-6' } } },
        mode: { default: 'goal' },
        embedder: { default: 'openai' },
      },
    });
    // The result must validate against the real config schema.
    expect(moxxyConfigSchema.safeParse(parsed).success).toBe(true);
  });

  it('MERGES into the existing package ledger instead of clobbering it', async () => {
    // Simulate ensureProvider/installPlugins enabling packages BEFORE the wizard
    // persists the provider default + model (the exact init ordering).
    await setPluginEnabled('@moxxy/plugin-provider-anthropic', true, { configPath });
    await setPluginEnabled('@moxxy/plugin-telegram', true, { configPath });

    await applyInitConfig(
      { provider: 'anthropic', model: 'claude-sonnet-4-6', mode: 'default', embedder: 'tfidf' },
      { configPath },
    );

    const parsed = (await readParsed()) as {
      plugins: {
        packages: Record<string, { enabled: boolean }>;
        provider: { default: string };
      };
    };
    // Ledger survived the merge.
    expect(parsed.plugins.packages['@moxxy/plugin-provider-anthropic']).toEqual({ enabled: true });
    expect(parsed.plugins.packages['@moxxy/plugin-telegram']).toEqual({ enabled: true });
    // And the provider default landed alongside it.
    expect(parsed.plugins.provider.default).toBe('anthropic');
  });

  it('omits the tfidf floor, a null model, and the security block by default', async () => {
    await applyInitConfig(
      { provider: 'anthropic', model: null, mode: 'default', embedder: 'tfidf' },
      { configPath },
    );
    const parsed = (await readParsed()) as { plugins: Record<string, unknown>; security?: unknown };
    expect(parsed.plugins.embedder).toBeUndefined();
    expect(parsed.plugins.provider).toEqual({ default: 'anthropic' });
    expect(parsed.security).toBeUndefined();
  });

  it('writes security.enabled only when opted in', async () => {
    await applyInitConfig(
      { provider: 'anthropic', mode: 'default', embedder: 'tfidf', security: { enabled: true } },
      { configPath },
    );
    const parsed = (await readParsed()) as { security: { enabled: boolean } };
    expect(parsed.security.enabled).toBe(true);
  });

  it('records fallbacks (excluding the primary) and never references the vault key', async () => {
    await applyInitConfig(
      { provider: 'anthropic', mode: 'default', embedder: 'tfidf', fallbacks: ['anthropic', 'openai'] },
      { configPath },
    );
    const raw = await fs.readFile(configPath, 'utf8');
    const parsed = parseYaml(raw) as { plugins: { provider: { fallbacks: string[] } } };
    expect(parsed.plugins.provider.fallbacks).toEqual(['openai']);
    // Like `moxxy provision`, the key lives in the vault under its canonical
    // name — the config must not carry a ${vault:...} apiKey ref.
    expect(raw).not.toContain('apiKey');
    expect(raw).not.toContain('${vault:');
  });

  it('preserves user comments across the merge (comment-preserving round-trip)', async () => {
    await fs.writeFile(configPath, '# my hand-written config\nplugins:\n  packages: {}\n');
    await applyInitConfig(
      { provider: 'anthropic', mode: 'default', embedder: 'tfidf' },
      { configPath },
    );
    const raw = await fs.readFile(configPath, 'utf8');
    expect(raw).toContain('# my hand-written config');
  });
});

describe('setProviderEnabled', () => {
  it('serializes two concurrent toggles so neither update is lost', async () => {
    // Two rapid cross-client toggles (e.g. desktop + TUI hitting the same
    // runner) each read-merge-write config.yaml on DIFFERENT providers. Without
    // the config writer's mutex the second read would see the pre-first-write
    // snapshot and clobber the first provider's flag (last-writer-wins). The
    // module-level `configMutex` makes the second reader see the first's result.
    await Promise.all([
      setProviderEnabled('openai', false, { configPath }),
      setProviderEnabled('anthropic', false, { configPath }),
    ]);

    // Both landed: the file must reflect both disabled flags, not just one.
    const parsed = (await readParsed()) as {
      plugins: { provider: { items: Record<string, { enabled: boolean }> } };
    };
    expect(parsed.plugins.provider.items.openai).toEqual({ enabled: false });
    expect(parsed.plugins.provider.items.anthropic).toEqual({ enabled: false });
    expect([...(await loadDisabledProviders({ configPath }))].sort()).toEqual([
      'anthropic',
      'openai',
    ]);
  });

  it('a later toggle overwrites the same provider flag deterministically', async () => {
    await setProviderEnabled('openai', false, { configPath });
    await setProviderEnabled('openai', true, { configPath });
    expect(await loadDisabledProviders({ configPath })).toEqual([]);
  });
});

describe('model defaults', () => {
  it('are empty before anything is set', async () => {
    await expect(loadModelDefaults({ configPath })).resolves.toEqual({ provider: null, model: null, effort: 'off', fast: false });
  });

  it('lets the TUI and desktop use the Google account model for existing default entries', async () => {
    const provider = 'antigravity';
    await setModelDefaults({ model: { provider, model: 'default' } }, { configPath });
    await expect(loadActiveModel({ configPath })).resolves.toBeUndefined();
    await expect(loadModelDefaults({ configPath })).resolves.toMatchObject({ provider, model: null });

    await setModelDefaults({ model: { provider, model: 'gemini-4-neon' } }, { configPath });
    await expect(loadActiveModel({ configPath })).resolves.toBe('gemini-4-neon');
    await expect(loadModelDefaults({ configPath })).resolves.toMatchObject({ model: 'gemini-4-neon' });
  });

  it('set the provider, its model, the effort and the fast tier where every surface reads them', async () => {
    await setModelDefaults({ model: { provider: 'codex-agent', model: 'gpt-6-luna' }, effort: 'medium', fast: true }, { configPath });

    const parsed = await readParsed();
    expect(parsed).toEqual({
      plugins: { provider: { default: 'codex-agent', items: { 'codex-agent': { model: 'gpt-6-luna' } } } },
      context: { reasoning: { effort: 'medium' }, fast: true },
    });
    expect(moxxyConfigSchema.safeParse(parsed).success).toBe(true);
    await expect(loadModelDefaults({ configPath })).resolves.toEqual({
      provider: 'codex-agent',
      model: 'gpt-6-luna',
      effort: 'medium',
      fast: true,
    });
  });

  it('write effort "off" as reasoning switched off', async () => {
    await setModelDefaults({ effort: 'off', fast: false }, { configPath });

    expect(await readParsed()).toEqual({ context: { reasoning: false, fast: false } });
    await expect(loadModelDefaults({ configPath })).resolves.toMatchObject({ effort: 'off', fast: false });
  });

  it("read reasoning switched on without an effort as the provider's own, which is not a level to set", async () => {
    await fs.writeFile(configPath, 'context:\n  reasoning: true\n');

    await expect(loadModelDefaults({ configPath })).resolves.toMatchObject({ effort: 'default' });
  });

  it('keep the rest of the file: comments, other providers, the other context settings', async () => {
    await fs.writeFile(
      configPath,
      [
        '# my setup',
        'plugins:',
        '  provider:',
        '    default: anthropic',
        '    fallbacks: [openai]',
        '    items:',
        '      anthropic:',
        '        model: claude-sonnet-5-5',
        '      codex-agent:',
        '        enabled: true',
        'context:',
        '  lazyTools: true',
        '',
      ].join('\n'),
    );

    await setModelDefaults({ model: { provider: 'codex-agent', model: 'gpt-6-luna' }, effort: 'high', fast: true }, { configPath });

    const raw = await fs.readFile(configPath, 'utf8');
    expect(raw).toContain('# my setup');
    expect(await readParsed()).toEqual({
      plugins: {
        provider: {
          default: 'codex-agent',
          fallbacks: ['openai'],
          items: { anthropic: { model: 'claude-sonnet-5-5' }, 'codex-agent': { enabled: true, model: 'gpt-6-luna' } },
        },
      },
      context: { lazyTools: true, reasoning: { effort: 'high' }, fast: true },
    });
  });

  it('change only what is named: a new model leaves the effort as it was, a new effort leaves the model', async () => {
    await fs.writeFile(configPath, 'context:\n  reasoning: true\n  fast: true\n');

    await setModelDefaults({ model: { provider: 'codex-agent', model: 'gpt-6-luna' } }, { configPath });
    await expect(loadModelDefaults({ configPath })).resolves.toEqual({
      provider: 'codex-agent',
      model: 'gpt-6-luna',
      effort: 'default',
      fast: true,
    });

    await setModelDefaults({ effort: 'low' }, { configPath });
    await setModelDefaults({ fast: false }, { configPath });
    await expect(loadModelDefaults({ configPath })).resolves.toEqual({
      provider: 'codex-agent',
      model: 'gpt-6-luna',
      effort: 'low',
      fast: false,
    });
  });

  it('do not lose a change made at the same moment', async () => {
    await Promise.all([
      setModelDefaults({ model: { provider: 'codex-agent', model: 'gpt-6-luna' } }, { configPath }),
      setProviderEnabled('anthropic', false, { configPath }),
    ]);

    const parsed = (await readParsed()) as { plugins: { provider: { items: Record<string, unknown> } } };
    expect(parsed.plugins.provider.items).toEqual({ 'codex-agent': { model: 'gpt-6-luna' }, anthropic: { enabled: false } });
  });
});

describe('replaceProviderName', () => {
  it('moves the default and fallbacks to the new name, keeping the rest of the file', async () => {
    await fs.writeFile(configPath, [
      '# my settings',
      'plugins:',
      '  provider:',
      '    default: openai-codex',
      '    fallbacks: [anthropic, openai-codex, codex-agent]',
      '    items:',
      '      openai-codex: { model: gpt-6-luna }',
      '  packages:',
      '    "@moxxy/plugin-self-update": { enabled: true }',
      '',
    ].join('\n'));

    expect(await replaceProviderName('openai-codex', 'codex-agent', { configPath })).toBe(true);

    const raw = await fs.readFile(configPath, 'utf8');
    expect(raw).toContain('# my settings');
    const parsed = parseYaml(raw) as { plugins: { provider: Record<string, unknown>; packages: unknown } };
    expect(parsed.plugins.provider.default).toBe('codex-agent');
    // The new default is not repeated as its own fallback.
    expect(parsed.plugins.provider.fallbacks).toEqual(['anthropic']);
    expect(parsed.plugins.packages).toEqual({ '@moxxy/plugin-self-update': { enabled: true } });
  });

  it('renames a fallback in place when the default is something else', async () => {
    await fs.writeFile(configPath, 'plugins:\n  provider:\n    default: anthropic\n    fallbacks: [openai-codex, zai]\n');

    expect(await replaceProviderName('openai-codex', 'codex-agent', { configPath })).toBe(true);

    const parsed = (await readParsed()) as { plugins: { provider: Record<string, unknown> } };
    expect(parsed.plugins.provider).toEqual({ default: 'anthropic', fallbacks: ['codex-agent', 'zai'] });
  });

  it('changes nothing when the file does not name the old provider', async () => {
    const original = 'plugins:\n  provider:\n    default: claude-code\n';
    await fs.writeFile(configPath, original);

    expect(await replaceProviderName('openai-codex', 'codex-agent', { configPath })).toBe(false);
    expect(await fs.readFile(configPath, 'utf8')).toBe(original);
  });

  it('treats a missing file as nothing to change', async () => {
    expect(await replaceProviderName('openai-codex', 'codex-agent', { configPath })).toBe(false);
    await expect(fs.access(configPath)).rejects.toThrow();
  });
});

describe('skills from the home Claude Code and Codex folders', () => {
  it('is off when the config does not say', async () => {
    await expect(loadSkillHomeFolders({ configPath })).resolves.toBe(false);
  });

  it('is saved as skills.includeHomeFolders, keeps the other skill keys and passes the schema', async () => {
    await fs.writeFile(configPath, 'skills:\n  extraDirs: [/opt/skills] # mine\n');
    await setSkillHomeFolders(true, { configPath });
    await expect(loadSkillHomeFolders({ configPath })).resolves.toBe(true);
    const raw = await fs.readFile(configPath, 'utf8');
    expect(raw).toContain('# mine');
    const parsed = moxxyConfigSchema.parse(await readParsed());
    expect(parsed.skills).toEqual({ extraDirs: ['/opt/skills'], includeHomeFolders: true });
    await setSkillHomeFolders(false, { configPath });
    await expect(loadSkillHomeFolders({ configPath })).resolves.toBe(false);
  });
});
