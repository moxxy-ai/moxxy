---
'@moxxy/plugin-provider-ai-gateway': minor
'@moxxy/plugin-plugins-admin': patch
---

New provider: the Vercel AI Gateway through the Vercel AI SDK (`ai` 7.1.2). One `AI_GATEWAY_API_KEY` reaches every Gateway model that can call tools; the AI SDK runs one model step per call without executing tools, so Moxxy's harness keeps the loop, tools, permissions and retries. Supports images/PDFs/audio, reasoning effort and replay, fast twins, Anthropic prompt-cache markers and cache-aware token usage.

The plugin catalog lists it, and the desktop seed and `install.sh` ship it with the other providers.
