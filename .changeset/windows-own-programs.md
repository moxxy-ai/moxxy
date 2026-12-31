---
'@moxxy/sdk': minor
'@moxxy/channel-kit': patch
'@moxxy/plugin-stt-local': patch
'@moxxy/cli': patch
'@moxxy/desktop': patch
---

On Windows Moxxy starts PowerShell, taskkill, Explorer, winget, ffmpeg, ffplay and the git behind "Files changed" by their whole path, so a file with such a name in a project is never run in their place.

For plugin authors: `windowsPowerShell`, `windowsTaskkill` and `windowsExplorer` from `@moxxy/sdk/server` give those paths, and `installedProgram` the one of a program the person installed.
