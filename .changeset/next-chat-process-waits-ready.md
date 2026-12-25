---
'@moxxy/cli': patch
'@moxxy/desktop': patch
---

A new chat in the desktop app opens almost at once. While you work in one chat, the app keeps a process ready for the next one: the code is already loaded, and it becomes your chat when you open it. It takes the memory of one idle chat, starts no agent, uses no tokens and ends with the app. It loads only the extensions a chat on your computer would load, never one that you or an administrator switched off. When you open two chats in quick succession, right after an update, when the folder of a chat switches off an extension that is loaded already, or when the waiting process has ended or does not answer within 60 seconds, the chat starts the usual way.
