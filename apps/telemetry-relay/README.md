# Desktop telemetry relay

Moxxy Desktop sends its product analytics and error reports here, never straight to OpenPanel or GlitchTip. The relay keeps the OpenPanel secret and the GlitchTip DSN on the server, checks every event and report against the shared contracts in `@moxxy/desktop-ipc-contract` (`/telemetry`, `/error-report`), limits how often one address may post and forwards each event and report once.

Analytics events reach the relay only when the person turned on **Settings → Analytics → Basic data and error reports**; with that on, error reports are sent automatically too. With it off, an error report is sent only when the person chooses **Send report** after seeing exactly what it holds (on the error screen, or for a crash in the summary shown at the next start). Builds without `VITE_TELEMETRY_URL` send no analytics, and builds without `VITE_ERROR_REPORTS_URL` send no error reports.

## What it accepts

`POST /v1/events` with `content-type: application/json` and a body of at most 32 KB:

```json
{ "events": [{ "id": "<uuid>", "name": "desktop_task_completed", "installId": "<uuid>",
  "occurredAt": "2026-12-17T10:00:00.000Z", "appVersion": "1.2.3", "platform": "darwin", "arch": "arm64" }] }
```

- `name` is one of `desktop_first_launch`, `desktop_active_day`, `desktop_task_completed`, `desktop_feature_used`.
- `feature` is present only on `desktop_feature_used` and is one of `voice`, `attachment`, `workflow_run`.
- Any other field, name or value makes the whole batch a `400`.

Answers: `202` when every event was forwarded or had already been forwarded, `502` when OpenPanel did not take one (the desktop keeps the batch and retries), `429` with `retry-after` over the rate limit, `413` over the size cap, `415` for another content type. `GET /healthz` returns `{"status":"ok"}`.

`POST /v1/errors` with `content-type: application/json` and one error report as the body:

```json
{ "id": "<uuid>", "kind": "error", "errorType": "TypeError", "errorCode": "E_CHAT", "process": "renderer",
  "appVersion": "1.2.3", "platform": "darwin", "arch": "arm64", "environment": "production",
  "occurredAt": "2026-12-17T10:00:00.000Z",
  "frames": [{ "file": "app:///dist/assets/index-abc.js", "function": "ChatView", "line": 12, "column": 40 }] }
```

- There is no message field. `frames` holds at most 40 locations inside the app bundle (`app:///dist/…` or `app:///dist-electron/…`).
- Any other field or value is a `400`. The other answers are the same as for events, plus `503` when the relay has no `GLITCHTIP_DSN`.

## What it sends to GlitchTip

One Sentry envelope per report to the DSN's project: the report's fields as an event (`release` is `moxxy-desktop@<appVersion>`, `environment` is the report's), with no user, request, server name, breadcrumbs or extra data. GlitchTip stores the IP address that sends it an event, whatever the event says, so the desktop never talks to GlitchTip directly: the relay sends with its own address and none of the desktop's headers. A retried report is sent once.

## What it sends to OpenPanel

One `POST <OPENPANEL_URL>/track` per event: `type: "track"`, the event name, `profileId` set to the random install id, and the properties `appVersion`, `platform`, `arch`, `feature` (when present) and `__timestamp`. The relay does not forward the client IP address or the desktop's user agent. OpenPanel would otherwise place every event where the relay runs, so each event also carries `__ip: 127.0.0.1`: a private address has no location, and OpenPanel records none. The client address is used only in memory for the rate limit.

Event ids already forwarded are remembered in memory for eight days, longer than the desktop keeps an unsent event, so a retry is counted once. A restart forgets them; run one replica.

## Deploy

1. Build the image from the repository root with `apps/telemetry-relay/Dockerfile`. It listens on port `4782`, runs as the `node` user, has its own health check and needs no volume. Run one replica behind an HTTPS proxy.
2. In OpenPanel, open the **Moxxy Desktop** project and create a client with write access. Set these runtime variables on the service and keep the secret out of the build:

   | Variable | Value |
   | --- | --- |
   | `OPENPANEL_URL` | The OpenPanel API origin, e.g. `https://openpanel-api.example.com`: the API service, not the dashboard (the dashboard answers `/track` with a redirect to its login) |
   | `OPENPANEL_CLIENT_ID` | The client's id |
   | `OPENPANEL_CLIENT_SECRET` | The client's secret |
   | `GLITCHTIP_DSN` | Optional: the GlitchTip project's DSN (`https://<key>@<host>/<id>`). Without it `/v1/errors` answers `503` |
   | `MAX_REQUESTS_PER_MINUTE` | Optional, per address, default `30` |

3. Check routing from outside: `curl -i https://telemetry.example.com/healthz` returns `200`, and `curl -i https://telemetry.example.com/v1/events` returns `405`.
4. In the GitHub repository under **Settings → Secrets and variables → Actions → Variables**, set `VITE_TELEMETRY_URL=https://telemetry.example.com/v1/events` and `VITE_ERROR_REPORTS_URL=https://telemetry.example.com/v1/errors`. The next desktop release sends analytics and error reports to it. Only release builds get the variable, so fork and pull-request builds send nothing.

Disable request and response body logging on the proxy. Keep the raw events in OpenPanel for 90 days and error events in GlitchTip for 30 days. In GlitchTip, set alerts for the `production` environment only: development builds report as `development`.

## Run it locally

```sh
pnpm install --frozen-lockfile
pnpm --filter @moxxy/desktop-ipc-contract... build
pnpm --filter @moxxy/telemetry-relay test
node --env-file=/path/to/relay.env apps/telemetry-relay/server.mjs
```

`PORT` defaults to 4782 and `HOST` to `127.0.0.1`. A development desktop accepts `VITE_TELEMETRY_URL=http://127.0.0.1:4782/v1/events` and `VITE_ERROR_REPORTS_URL=http://127.0.0.1:4782/v1/errors`; `VITE_ERROR_REPORTS_ENVIRONMENT` (`development` or `production`) overrides the environment the build reports under.
