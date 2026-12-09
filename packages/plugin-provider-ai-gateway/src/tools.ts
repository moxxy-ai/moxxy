/**
 * Moxxy tools → AI SDK tools. They carry a JSON schema and no `execute`, so
 * the AI SDK hands every call back and Moxxy's harness runs the tool, with
 * its permission checks and log.
 */
import { jsonSchema, tool, type JSONSchema7, type ToolSet } from 'ai';
import { zodToJsonSchema, type ToolDef } from '@moxxy/sdk';

const ANTHROPIC_CACHE = { anthropic: { cacheControl: { type: 'ephemeral' } } } as const;

export function toGatewayTools(
  tools: ReadonlyArray<ToolDef> | undefined,
  opts: { readonly cache: boolean },
): ToolSet | undefined {
  if (!tools || tools.length === 0) return undefined;
  const out: ToolSet = {};
  tools.forEach((def, index) => {
    const schema = (def.inputJsonSchema ?? zodToJsonSchema(def.inputSchema)) as JSONSchema7;
    // A cache marker on the last tool caches the whole tool list.
    const cacheThis = opts.cache && index === tools.length - 1;
    out[def.name] = tool({
      description: def.description,
      inputSchema: jsonSchema(schema),
      ...(cacheThis ? { providerOptions: ANTHROPIC_CACHE } : {}),
    });
  });
  return out;
}
