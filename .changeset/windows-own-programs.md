---
'@moxxy/sdk': minor
'@moxxy/cli': patch
'@moxxy/desktop': patch
---

On Windows Moxxy starts PowerShell, taskkill, Explorer and winget by their whole path, so a file with such a name in a project is never run in their place.

For plugin authors: `windowsPowerShell`, `windowsTaskkill` and `windowsExplorer` from `@moxxy/sdk/server` give those paths.
