---
'@moxxy/desktop': minor
'@moxxy/desktop-host': minor
'@moxxy/desktop-ipc-contract': minor
'@moxxy/telemetry-relay': minor
---

Review and send a sanitized report from an error, the next-start crash notice, Settings or the command palette. Report a bug includes an optional note. Automatic reporting requires Error diagnostics and excludes notes. Reports carry app state and can include recent approved actions. Builds without `VITE_ERROR_REPORTS_URL` send no reports.
