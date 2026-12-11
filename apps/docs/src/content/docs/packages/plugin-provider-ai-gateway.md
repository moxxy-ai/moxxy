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

Create a key in the Vercel dashboard (AI Gateway → API Keys). Choose Vercel AI
Gateway in the desktop setup's **I have an API key** form, or store the key as
`AI_GATEWAY_API_KEY` with `moxxy init`, `/vault`, or the desktop provider settings.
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

Nothing is built in. Until a key is connected the provider is not offered at
all; once it is, every model comes from the Gateway's public model list
(`GET https://ai-gateway.vercel.sh/v1/models`, no key sent), together with its
context window, output limit, inputs and reasoning options. The provider reads
the list as soon as it is connected and again when a conversation asks for a
model released since. The desktop model picker reads the same list
(`@moxxy/plugin-provider-ai-gateway/catalog`, which does not load the AI SDK).
The TUI `/model` picker and the Telegram and Discord `/model` commands show it
as well: Moxxy reads the list for a connected Gateway at start and when its key
is saved (`discoverModels`), also while another provider is the active one.
The picker lists conversational language models. Models without tool support
receive text turns through the same harness. Fast mode selects the fast twin
of its model. Embedding and batch models serve separate workloads.

## Reasoning

Moxxy's reasoning switch reaches every Gateway model through the AI SDK's
`reasoning` setting:

| Moxxy | Sent to the Gateway |
| --- | --- |
| off (the default) | `none` for a model that can stop thinking; nothing for one that always thinks or never does |
| on, no level | `provider-default`: the model's own depth |
| on, a level | that level, moved to the closest one the model lists |

Use the desktop conversation's Effort menu to choose Default or a specific
level. The menu offers Off when the catalog lists an off setting. Switching
models keeps the conversation's chosen preference.

## What is supported

| Feature | How |
| --- | --- |
| Text, tool calls with streamed input | AI SDK stream parts → Moxxy events |
| Images, PDFs, audio | sent when the model's Gateway entry lists that input; otherwise a one-line note takes its place, so a text-only model still answers |
| Images returned by a tool (screenshots) | inside the tool result; for a text-only model the result's text says the image was left out |
| Reasoning on/off and effort | AI SDK `reasoning` (see Reasoning above) |
| Reasoning replay | each reasoning part's provider metadata (signatures, encrypted content) is kept and sent back |
| Fast mode | runs the model's `-fast` twin when the Gateway has one |
| Prompt cache | Moxxy's cache hints become Anthropic `cacheControl` markers on `anthropic/*` models; other vendors cache by themselves |
| Token usage | uncached input, cache reads and cache writes counted apart |
| Errors | 401 named as a key problem; 403 keeps Vercel's reason (free tier, card check); rate limits and server errors marked retryable; context overflow keeps the vendor's text for compaction |

## Limits

- Reasoning another provider produced is not replayed to a Gateway model (its signatures cannot be verified there).
- No token estimate before a call: the harness works from the usage the Gateway reports with each answer, and the Vercel dashboard shows the exact counts.
- A model that always thinks cannot be switched off; Moxxy sends it no reasoning setting and it keeps thinking.
- The first message waits for the catalog. If no model is picked, the conversation starts with the first tool-capable model in the catalog, or the first available chat model if none supports tools.
