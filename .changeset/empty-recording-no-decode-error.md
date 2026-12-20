---
'@moxxy/client-platform-web': patch
---

A voice recording stopped before its first audio frame (a very short press, or a microphone that delivers nothing) now ends as an empty capture, so the app says no speech was heard instead of failing with "Unable to decode audio data". A recording that really cannot be decoded shows "Couldn’t process the recording — check the microphone and try again." instead of the browser's raw error.
