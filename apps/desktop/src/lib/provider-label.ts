/**
 * The names people know services by, for provider ids that do not say it
 * (`ai-gateway` is Vercel's). Shared by onboarding, Settings → Providers and
 * the model picker so a provider reads the same everywhere. The id itself
 * stays in aria-labels, commands and config.
 */
const LABEL: Readonly<Record<string, string>> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  'ai-gateway': 'Vercel AI Gateway',
};

export function providerLabel(name: string): string {
  return LABEL[name] ?? name;
}
