---
'@moxxy/desktop': patch
'@moxxy/desktop-host': patch
'@moxxy/sdk': patch
'@moxxy/client-core': patch
'@moxxy/desktop-ipc-contract': patch
'@moxxy/core': patch
'@moxxy/workspace-registry': patch
---

Pictures show in the chat again. A picture a message shows from a file on this computer (for example a mockup the agent saved) is drawn in the message instead of a broken image, opens in the preview on a click, and is listed in Media. An image a tool made or looked at shows right under the folded work of its turn, so it no longer hides until the work is opened; working screenshots from clicking and typing stay inside the details. Several pictures loading at once no longer read their files again and again, and the window keeps at most about 20 MB of them. In Media, thumbnails load one at a time and skip tiles scrolled past, and an image you click no longer waits behind all of them: at most one thumbnail still loading finishes first, and the image stops loading when you close it. A large image the app cannot shrink by itself (a BMP scan, a WebP or a GIF over 1.5 MB) now shows a thumbnail in Media instead of an icon: the window draws it, and the app keeps it, so it is not drawn again after a restart. A picture file that is rewritten gets a new thumbnail instead of keeping the old one, and thumbnails are kept to about 500 MB on the disk (checked at start and every 32 thumbnails written), removing those shown longest ago first. Checking that a chat may be read, which Media does before every thumbnail and every slice of an image, no longer reads the description of every chat on the computer: an ordinary chat is checked from its own files.
