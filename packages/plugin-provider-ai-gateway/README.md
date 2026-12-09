# @moxxy/plugin-provider-ai-gateway

The **Vercel AI Gateway** `LLMProvider` for [moxxy](https://moxxy.ai): every
model on the Gateway with one key, through the Vercel AI SDK. The AI SDK only
carries the model call; Moxxy's harness keeps the loop, the tools and the
permissions.

```ts
import { aiGatewayPlugin } from '@moxxy/plugin-provider-ai-gateway';

session.pluginHost.registerStatic(aiGatewayPlugin);
session.providers.setActive('ai-gateway', { apiKey: process.env.AI_GATEWAY_API_KEY });
```

## Layout

| File | Does |
| --- | --- |
| `src/index.ts` | plugin + provider definition (auth, key check) |
| `src/provider.ts` | `AiGatewayProvider`: one `streamText` step per call |
| `src/messages.ts` | Moxxy messages → AI SDK prompt, cache markers |
| `src/tools.ts` | Moxxy tools → AI SDK tools without `execute` |
| `src/stream.ts` | AI SDK stream parts → Moxxy events |
| `src/errors.ts` | errors → Moxxy `error` events |
| `src/models.ts` | Gateway catalog → model descriptors, effort, fast twins |
| `src/fallback-catalog.generated.ts` | built-in model list (`scripts/refresh-fallback-catalog.mjs`) |

Docs: `apps/docs/src/content/docs/packages/plugin-provider-ai-gateway.md`.
