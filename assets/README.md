# README media

Assets referenced by the top-level `README.md`.

Present:

- `brand/` — the logo itself: the master picture, the mark, app icons and
  menu-bar glyphs it is built into, and the script that regenerates every
  variant. The retired woven mark's wordmark, lockups and social card are in
  `brand/alternates/weave/`. See `brand/README.md`.
- `moxxy-ai-video.mp4` — animated moxxy video presentation.
- `tui-demo.gif` (+ `tui-demo.mp4`) — real recorded CLI TUI session (`moxxy 0.48.1`): boot splash -> prompt -> automatic reads -> consequence-first `Edit` approval -> diff view -> `Bash` approval -> passing `npm test` -> summary (`1200x638`).
- `desktop-demo.gif` (+ `desktop-demo.mp4`) — real recorded Electron desktop session (`MoxxyAI Workspaces 0.54.1`): multi-workspace sidebar -> prompt -> `Edit` and `Bash` approval sheets -> passing `npm test` -> summary (`1200x740`).
- `desktop-browser-demo.gif` (+ `desktop-browser-demo.mp4`) — live split-screen browser use (`MoxxyAI Workspaces 0.54.1`): prompt -> `browser_allow_site` approval (`Allow for session`) -> embedded Chromium pane opens `news.ycombinator.com` with takeover bar -> structured summary (`1200x740`).
- `desktop-workflows-demo.gif` (+ `desktop-workflows-demo.mp4`) — visual workflows and automations (`MoxxyAI Workspaces 0.54.1`): Automations list -> visual DAG builder -> step dependency inspector -> `Generate workflow with AI` modal -> 6-node parallel DAG (`1200x740`).

## Capturing the TUI

No screen-capture tooling is committed. The easiest reproducible route is
[`vhs`](https://github.com/charmbracelet/vhs):

```sh
brew install vhs
vhs assets/tui.tape       # writes assets/tui-demo.gif
```

(See `tui.tape` for the script.) Or record any terminal with `asciinema` /
QuickTime and export to GIF.
