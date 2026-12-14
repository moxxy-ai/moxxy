import { describe, expect, it } from 'vitest';
import { configuredDefaultModels } from './default-models.js';

describe('configuredDefaultModels', () => {
  it('reads the model set for each provider', () => {
    const models = configuredDefaultModels({
      plugins: {
        provider: {
          default: 'codex-agent',
          items: { 'codex-agent': { model: 'gpt-6-luna' }, anthropic: { model: 'claude-sonnet-5-5' } },
        },
      },
    });

    expect(models).toEqual({ 'codex-agent': 'gpt-6-luna', anthropic: 'claude-sonnet-5-5' });
  });

  it('lets the signed-in Google account supply its model instead of pinning the placeholder', () => {
    const items = { antigravity: { model: 'default' }, local: { model: 'default' } };
    expect(configuredDefaultModels({ plugins: { provider: { items } } })).toEqual({ local: 'default' });
    items.antigravity.model = 'gemini-4-hydrogen';
    expect(configuredDefaultModels({ plugins: { provider: { items } } }).antigravity).toBe('gemini-4-hydrogen');
  });

  it('leaves out a provider that has no model set', () => {
    const models = configuredDefaultModels({
      plugins: { provider: { items: { openai: { enabled: false }, local: { config: { baseURL: 'http://x' } } } } },
    });

    expect(models).toEqual({});
  });

  it('is empty without a provider block', () => {
    expect(configuredDefaultModels({})).toEqual({});
  });
});
