---
'@moxxy/desktop-host': patch
'@moxxy/desktop': patch
---

"Finishing the update" does much less work. The installer carries far fewer files, and putting the OpenAI connection in place reads far less from the disk. If you close Moxxy before it is done, the next start goes on with the extensions that are left instead of copying all of them again, the copies of the versions it replaced are kept, and an extension you updated yourself in the meantime stays at your version.
