---
'@moxxy/desktop': minor
'@moxxy/desktop-host': minor
'@moxxy/desktop-ipc-contract': minor
'@moxxy/desktop-ui': patch
'@moxxy/telemetry-relay': minor
---

Add three opt-in controls in Settings → Analytics and ask before provider setup. Basic analytics counts launches, active days, sessions, setup and task outcomes. Feature usage adds views, models, approved tools and timing. Turning basic analytics off clears its random ID and queue. Error diagnostics works independently. Builds without `VITE_TELEMETRY_URL` send no analytics events.
