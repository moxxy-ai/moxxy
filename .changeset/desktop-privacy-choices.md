---
'@moxxy/desktop': minor
'@moxxy/desktop-host': minor
'@moxxy/desktop-ipc-contract': minor
'@moxxy/desktop-ui': patch
'@moxxy/telemetry-relay': minor
---

Add **Settings → Analytics** with two groups, both off by default. **Essential** (recommended) holds **Basic data and error reports**; **Optional** holds **Feature usage**, which needs the essential data. Turning the essential data off turns both off, stops any send in progress and deletes the local analytics id and queue; turning it on again starts a new period with a new id. A first run asks the question in a new onboarding step after the model is chosen; an updated installation gets a one-time notice instead, and closing it keeps analytics off. A choice made in Settings answers the notice too. The palette (`⌘K` / `Ctrl+K`) finds the settings by "analytics", "telemetry", "privacy" or "crash reports".

With the essential data on, Moxxy counts its first launch, each day it is used and each task you started that finished; with feature usage also on, it counts using voice, attaching a file and running a workflow by hand. Events carry only a random id, the app version, the platform and the processor type, never chats, prompts, files, paths or account details. They go to the new `apps/telemetry-relay` service, which holds the OpenPanel secret, checks each event, limits requests, counts a retried event once and records no location. Events wait through an outage (at most 500, for at most a week). Builds without `VITE_TELEMETRY_URL` send no analytics events.
