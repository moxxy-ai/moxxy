---
'@moxxy/channel-kit': patch
'@moxxy/plugin-telegram': patch
'@moxxy/plugin-channel-discord': patch
---

`/tools` and `/skills` answer again in the Telegram bot. With hundreds of tools the list ran past Telegram's message size, Telegram refused it and the chat got nothing. Both bots now list the names only and say how to see more: `/tools gmail` lists the matching tools with what they do (the Discord commands take the word in their `name` option). Any command reply longer than one message now arrives in several, where Discord used to cut it off. In Telegram, `/cancel` also ends a permission prompt the turn was waiting on: the call is denied and the prompt loses its buttons.
