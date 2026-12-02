---
'@moxxy/cli': minor
'@moxxy/sdk': minor
'@moxxy/desktop': minor
---

Long conversations with many screenshots open with a fraction of the memory. A restored conversation no longer holds every picture: a screenshot is read from the disk when the chat, Media, the model or `recall` needs it, and each one is checked so a changed log shows no picture rather than a wrong one. New pictures, also in existing chats, are kept as files of their own under `~/.moxxy/sessions/<id>.media/` with their original bytes, so the transcript stops growing with every screenshot; existing transcripts are not changed. `MOXXY_SESSION_IMAGES=inline` keeps new pictures in the transcript as before. The Media pane no longer opens another picture under a tile after a transcript was rewritten. Runner protocol 38 sends older desktops through the full installer, so the app they can fall back to reads the new files too.
