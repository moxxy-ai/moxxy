---
'@moxxy/plugin-channel-whatsapp': patch
'@moxxy/plugin-provider-anthropic': patch
'@moxxy/sdk': patch
'@moxxy/cli': patch
'@moxxy/desktop': patch
---

Dependencies move to their current releases, which closes the advisories in Baileys 6 (WhatsApp) and in the bundled Python's pypdf and soupsieve. The desktop app moves to Electron 43.10.1.

- WhatsApp: messaging yourself keeps working when WhatsApp addresses that chat by your anonymous id instead of your number, and an allow-listed person is recognised by either one. The per-message secrets the new Baileys offers to store are not written to disk.
- Anthropic: requests use the current API version, which no longer accepts `temperature`, so it is left out there. Anthropic-compatible servers (z.ai, company gateways) keep getting the key header, API version and `temperature` they got before.
- Anonymizer: a copy that fails no longer shows "Copied".
