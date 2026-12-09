---
title: '@moxxy/plugin-provider-ai-gateway'
description: Vercel AI Gateway provider for moxxy — every Gateway model with one key, through the Vercel AI SDK.
---

`@moxxy/plugin-provider-ai-gateway` connects Moxxy to the
[Vercel AI Gateway](https://vercel.com/docs/ai-gateway). One Gateway key reaches
every model the Gateway offers (OpenAI, Anthropic, Google, xAI, DeepSeek and
more), picked by id such as `anthropic/claude-sonnet-5.5` or `openai/gpt-6.2-astra`.

The request travels through the [Vercel AI SDK](https://ai-sdk.dev) (`ai` 7.1.2,
`streamText`). The AI SDK only carries one model call; Moxxy's harness does
everything else, the same as with every other API-key provider:

- one model step per call (`stopWhen: isStepCount(1)`); Moxxy's loop decides what comes next;
- tools are sent as JSON schemas without `execute`: the AI SDK hands each call back and Moxxy runs it, with its permission checks and log;
- the AI SDK's own retries are off (`maxRetries: 0`); Moxxy's loop retries what is worth retrying;
- Stop cancels the HTTP request at once.

## Install

```sh
pnpm add @moxxy/plugin-provider-ai-gateway
```

The desktop app and `install.sh` ship it with the other providers.

## Auth

Create a key in the Vercel dashboard (AI Gateway → API Keys) and store it as
`AI_GATEWAY_API_KEY` (`moxxy init`, `/vault`, or the desktop provider settings).
The provider only uses that key: it refuses to start without one, so the AI SDK
never falls back to an environment variable or a Vercel OIDC token on its own.
Billing, spend limits and bring-your-own-key for single vendors are set in the
Vercel dashboard.

## Use

```ts
import { aiGatewayPlugin } from '@moxxy/plugin-provider-ai-gateway';

session.pluginHost.registerStatic(aiGatewayPlugin);
session.providers.setActive('ai-gateway', { apiKey: process.env.AI_GATEWAY_API_KEY });
```

## Models

The picker starts from a built-in list of popular models
(`src/fallback-catalog.generated.ts`, refreshed with
`node packages/plugin-provider-ai-gateway/scripts/refresh-fallback-catalog.mjs`).
When a conversation runs a model that list lacks, the provider reads the
Gateway's public model list (`GET https://ai-gateway.vercel.sh/v1/models`, no key)
and takes that model's context window, output limit and abilities from it.
Only language models that can call tools are offered; `-batch` models and
`-fast` twins are left out.

## What is supported

| Feature | How |
| --- | --- |
| Text, tool calls with streamed input | AI SDK stream parts → Moxxy events |
| Images, PDFs, audio | sent when the model's Gateway entry lists that input |
| Images returned by a tool (screenshots) | inside the tool result |
| Reasoning effort | AI SDK `reasoning`, moved to the closest level the model lists |
| Reasoning replay | each reasoning part's provider metadata (signatures, encrypted content) is kept and sent back |
| Fast mode | runs the model's `-fast` twin when the Gateway has one |
| Prompt cache | Moxxy's cache hints become Anthropic `cacheControl` markers on `anthropic/*` models; other vendors cache by themselves |
| Token usage | uncached input, cache reads and cache writes counted apart |
| Errors | 401/403 named as a key problem; rate limits and server errors marked retryable; context overflow keeps the vendor's text for compaction |

## Limits

- Reasoning another provider produced is not replayed to a Gateway model (its signatures cannot be verified there).
- Token counting is an estimate (~4 characters per token); the Gateway has no count endpoint.
- The desktop model picker shows the built-in list; a model outside it is used by typing its id.
