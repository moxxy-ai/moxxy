---
'@moxxy/runner': patch
'@moxxy/cli': patch
'@moxxy/desktop': patch
---

A chat in the desktop app opens without waiting for the providers it does not run on. Its runner answers the app first and asks the other providers afterwards whether they are signed in. The model picker, Settings → Providers and Settings → Default model show each of them, also the ones you added yourself, as soon as its sign-in is known. Channel bots still start with every sign-in known.
