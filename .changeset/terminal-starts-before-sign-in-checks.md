---
'@moxxy/core': patch
'@moxxy/cli': patch
---

The terminal (`moxxy` and `moxxy tui`) opens several times faster, most of all on a computer with a long history. It starts once the provider you use is ready and asks the others afterwards whether they are signed in. `/model` still asks again when it opens, so the list is always current.
