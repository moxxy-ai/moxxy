import { MoxxyError } from '@moxxy/sdk';

/**
 * The official OpenAI client, loaded when it is first needed: it is about 250
 * files, and a chat on another provider uses none of them. Node keeps it once
 * it is in; a load that failed is tried again by the next call.
 */
export async function loadOpenAI(): Promise<typeof import('openai')> {
  try {
    return await import('openai');
  } catch (cause) {
    throw new MoxxyError({
      code: 'PLUGIN_LOAD_FAILED',
      message: 'The OpenAI connection could not be loaded.',
      hint: 'Send the message again. If that does not help, restart Moxxy or install it again.',
      context: { provider: 'openai' },
      cause,
    });
  }
}
