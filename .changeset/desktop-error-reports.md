---
'@moxxy/desktop': minor
'@moxxy/desktop-host': minor
'@moxxy/desktop-ipc-contract': minor
'@moxxy/telemetry-relay': minor
---

Add error reports to GlitchTip. When the app hits an error, the error screen offers **Send report**: it first shows everything the report holds, sends it only after you confirm, and offers **Try again** when sending fails. This works whether analytics is on or off. With **Basic data and error reports** on, caught errors are sent without asking, and a crash from the last run is sent at the next start. With it off, the next start shows a short crash summary that you can review, send or dismiss.

A report holds the error type and a short code, the process (main, window or runner), the app version, the system and processor type, `development` or `production`, the time, and up to 40 code locations inside Moxxy's own bundle (`app:///dist/…`). It never holds the error message, file paths outside the app, chats, account details or the analytics id. Reports go through `apps/telemetry-relay` (`POST /v1/errors`), which checks each one against the same contract, sends a retried report once and forwards it to GlitchTip from its own address. GlitchTip stores the address of whoever sends it a report, so the person's address never reaches it. Builds without `VITE_ERROR_REPORTS_URL` send no reports, and relays without `GLITCHTIP_DSN` accept none.
