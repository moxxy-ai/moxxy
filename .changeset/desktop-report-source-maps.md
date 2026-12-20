---
'@moxxy/desktop': patch
'@moxxy/desktop-host': patch
'@moxxy/desktop-ipc-contract': patch
'@moxxy/telemetry-relay': patch
---

Match desktop error reports to the source files of the installed build, including hot updates. Resolve host and IPC frames to TypeScript and remove build-machine directory prefixes from source names. Report unexpected agent exits on the next launch using the existing privacy choice. Turning off feature usage now discards its pending events while preserving basic analytics.
