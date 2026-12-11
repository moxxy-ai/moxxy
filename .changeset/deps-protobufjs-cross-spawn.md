---
'@moxxy/desktop': patch
---

The local model's protobufjs moves to 7.6.6 (GHSA-vr58-973w-rrxh, GHSA-85hq-9rm8-3w8q). eslint's cross-spawn and minimatch move to 7.1.1 and 11.0.10. The glob in electron-builder and the css-what in the docs build are fixed only in majors their tools cannot load yet; they run only at build time, so SECURITY.md lists them as accepted.
