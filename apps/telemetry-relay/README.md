# Desktop telemetry relay

Moxxy Desktop sends its product analytics and error reports here, never straight to OpenPanel or GlitchTip. The relay keeps the OpenPanel secret and the GlitchTip DSN on the server, checks every event and report against the shared contracts in `@moxxy/desktop-ipc-contract` (`/telemetry`, `/error-report`), limits how often one address may post and forwards each event and report once.

**Basic analytics**, **Feature usage** and **Error diagnostics** start off. Features require basic analytics. Automatic reporting is independent. A person can review and explicitly send a manual report with all three off. Each missing build URL disables its own transmission. See [the data flow](../../docs/data-flow.md) for fields and consent behavior.

Deploy the compatible relay before distributing a v2 build. An older relay rejects new events and the desktop drops permanently invalid batches. Use separate OpenPanel projects and separate relay configurations for test and production.

## What it accepts

`POST /v1/events` with `content-type: application/json` and a body of at most 32 KB:

```json
{ "events": [{ "id": "<uuid>", "name": "desktop_task_completed", "installId": "<uuid>",
  "occurredAt": "2026-12-17T10:00:00.000Z", "appVersion": "1.2.3", "platform": "darwin", "arch": "arm64" }] }
```

- Legacy `name` is one of `desktop_first_launch`, `desktop_active_day`, `desktop_task_completed`, `desktop_feature_used`.
- `feature` is present only on `desktop_feature_used` and is one of `voice`, `attachment`, `workflow_run`.
- Version 2 also accepts the [closed measurement schemas](../../packages/desktop-ipc-contract/src/measurements.ts) in `data`. The client marks active days only on interaction. Filter by `version = 2` to avoid mixing launch-based days from older builds.
- Any other field, name or value makes the whole batch a `400`.

Answers: `202` when every event was forwarded or had already been forwarded, `502` when OpenPanel did not take one (the desktop keeps the batch and retries), `429` with `retry-after` over the rate limit, `413` over the size cap, `415` for another content type. `GET /healthz` returns `{"status":"ok"}`.

`POST /v1/errors` with `content-type: application/json` and one error report as the body:

```json
{ "id": "<uuid>", "kind": "error", "errorType": "TypeError", "errorCode": "E_CHAT", "process": "renderer",
  "appVersion": "1.2.3", "platform": "darwin", "arch": "arm64", "environment": "production",
  "occurredAt": "2026-12-17T10:00:00.000Z",
  "frames": [{ "file": "app:///dist/assets/index-abc.js", "function": "ChatView", "line": 12, "column": 40 }] }
```

- The optional `diagnostic` field includes typed state, category and up to 50 recent actions. The optional `feedback` field is required for `manual` and forbidden on automatic reports. The relay rejects notes that still match the local redaction rules.
- Deploy the relay before updating Desktop. The optional `diagnostic.failure` object requires this version of the strict schema. Older reports still work. Tool validation details require runner protocol 40 or later.
- There is no exception message field. `frames` holds at most 40 locations inside the app bundle (`app:///dist/…` or `app:///dist-electron/…`).
- New builds can include `buildId` and a `debugId` on each frame. Both must be UUIDs. The relay maps them to `dist` and `debug_meta.images`. Deploy this contract before releasing a desktop that includes those fields.
- Any other field or value is a `400`. The other answers are the same as for events, plus `503` when the relay has no `GLITCHTIP_DSN`.

## What it sends to GlitchTip

The relay sends one Sentry envelope to the DSN's project with the report's fields as an event (`release` is `moxxy-desktop@<appVersion>`, `environment` is the report's), with no user, request or server name. Diagnostic state goes in `contexts.desktop`, actions in breadcrumbs and reviewed feedback in `contexts.feedback`. Fingerprints use process, code or type, location, symptom and the bounded failure key. Configure new-issue alerts for production only. GlitchTip receives requests from the relay without the desktop's headers. The same in-memory retry protection applies to both routes.

### Reading failure details

Filter by the `cause` tag and inspect `contexts.failure`. A breadcrumb describes an observed action. It need not have caused the failure.

| Source | Interpretation |
|---|---|
| `tool` | `invalid_input` happens before execution. `invalid_output` can follow a side effect. Compare the approved field and type labels to the schema. `timeout` and `failed` carry no raw output. |
| `connection` | `no_workspace` indicates a missing target workspace. `not_connected` indicates a missing runner connection. `link_closed` indicates a lost session. The foreground connection can differ from the affected target. |
| `runner` | The supervisor supplies its last phase and a process exit code or signal. A lost session can precede the exit notification. The signal cannot establish the sender. |
| `renderer` | The window supplies its loading, ready or unresponsive state along with the observed exit reason and code. Native process exits can have no JS frames to resolve. |

## What it sends to OpenPanel

One `POST <OPENPANEL_URL>/track` per event: `type: "track"`, the event name, `profileId` set to the random install id, and the approved measurement properties, `appVersion`, `platform`, `arch`, `feature` (when present) and `__timestamp`. The relay does not forward the client IP address or the desktop's user agent. OpenPanel would otherwise place every event where the relay runs, so each event also carries `__ip: 127.0.0.1`: a private address has no location, and OpenPanel records none. The client address is used only in memory for the rate limit.

Event ids already forwarded are remembered in memory for eight days, longer than the desktop keeps an unsent event, so a retry is counted once. A restart forgets them; run one replica.

## Reports

[dashboards.mjs](./dashboards.mjs) exports eight OpenPanel dashboards with 27 project-independent charts. Print the definitions from the repository root with this command.

```sh
node --input-type=module -e "import {dashboards} from './apps/telemetry-relay/dashboards.mjs'; console.log(JSON.stringify(dashboards, null, 2))"
```

Each report specifies the chart, event series, breakdowns, filters and time window. Bind the definitions to the intended project when configuring a dashboard. Generating them does not connect to a server. They use the OpenPanel 2.3 report format. Check each report through the local Insights API after saving it. A native chart uses the dashboard's reporting window and timezone. Use the UTC queries below for exact rolling windows, percentiles, inactivity and failures per thousand. Do not sum daily unique counts to get weekly or monthly activity.

[reports.sql](./reports.sql) contains eight read-only queries for the OpenPanel ClickHouse events table. Run with a read-only account against the correct database, binding `project` to the project ID and `day` to the last complete UTC date. For example, with the read-only profile already configured locally, run

```sh
clickhouse-client --readonly=1 --multiquery --param_project="$PROJECT_ID" --param_day="$UTC_DATE" < apps/telemetry-relay/reports.sql
```

The 30-day window includes that day. Retention uses up to 90 days. Empty groups may return no rows. The queries provide the following definitions for OpenPanel dashboards.

| Report | Interpretation |
|---|---|
| Overview | DAU, WAU and MAU count distinct consenting installation IDs with an intentional interaction. New and returning use the start of measurement. An absent start within the window stays unknown. |
| Acquisition & Activation | Count starts, optional setup steps, first message and subsequent reply, and first successful task by cohort. Prerequisites can be skipped. The `node` and `cli` steps also carry an outcome and duration when a launch installed the runtime or the CLI by itself. That result waits in memory until the person agrees and is dropped if they decline. Compare installer download counts from GitHub Releases separately, excluding update assets. |
| Retention | D1/D7/D30 are exact day returns among sufficiently old cohorts. Inactivity means no observed activity for at least 7, 14 or 30 days among previously active IDs in scope. Withdrawal and uninstall are indistinguishable. |
| Feature Adoption | Count distinct installations, occurrences, repeats and attachment totals by event and outcome. Keep views, configuration starts, attempts and results separate. Legacy feature counters overlap with richer events. |
| AI Models | Provider, family, model, configured effort, harness, connection, authentication category, outcomes, successful task and first-token median and P95. An agent manages its own credentials. Older records with missing connection fields stay unknown. Unknown labels are grouped as custom. |
| Moxxy Tools | Browser, visible terminal, Bash and Computer Use by operation. One event stands for `count` calls of the same tool, operation and outcome in a task, with their total `durationMs`, so sum `count` for calls. Older events without `count` are one call. Count terminal and Bash separately. Approved calls time execution from approval. Denials measure decision time. A Computer Use step that a grant or a system permission blocked counts as denied, not failed. |
| Performance | Median and P95 by version and OS. Samples cover renderer startup, runner preparation, opening a chat, first token, tasks, transcription and long UI tasks. The tools report gives the mean time per successful call. Missing samples have null percentiles. |
| Release Quality | Successes and failures including timeouts form the denominator for failures per 1,000 tasks. Show cancellations and denials separately. Never join GlitchTip reports to installation IDs. |

Use the same window and schema across releases. Operational targets apply to raw events. Source maps, profile records, aggregates and backups require separate checks. Test the queries with two projects and a legacy event before enabling a chart.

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
4. In the GitHub repository under **Settings → Secrets and variables → Actions → Variables**, set `VITE_TELEMETRY_URL=https://telemetry.example.com/v1/events` and `VITE_ERROR_REPORTS_URL=https://telemetry.example.com/v1/errors`. Configure the source map upload below before enabling error reports. The release workflow reads these addresses independently of sign-in settings.

Disable request and response body logging on the proxy. Keep the raw events in OpenPanel for 90 days and error events in GlitchTip for 30 days. In GlitchTip, set alerts for the `production` environment only: development builds report as `development`.

## Release source maps

When `VITE_ERROR_REPORTS_URL` is set, each installer job needs repository variables `GLITCHTIP_URL` (HTTPS origin), `GLITCHTIP_ORG` and `GLITCHTIP_PROJECT` (slugs), and the Actions secret `GLITCHTIP_AUTH_TOKEN` with upload access. Missing upload settings or a failed upload stops the job before signing. Keep the token out of desktop and relay configuration. The relay uses only its DSN.

CI sets `MOXXY_SOURCE_MAPS=1`, builds hidden maps, checks the generated script IDs and uploads only paired scripts and maps. The maps include source content. Restrict access to the project and its files. Installers and hot updates carry the ID index without the maps. The Linux job signs the same output for hot updates. A report saved across an update keeps the original build and frame IDs.

The main build chains the compiler maps for `desktop-host` and `desktop-ipc-contract` into the release maps. The release check verifies the runner guard resolves to the TypeScript source and checks the paths of all uploaded sources, including workers. A linked checkout must not expose the build machine's home directory in source names.

To verify a release, send a development report with a known location in a built file. Check the original TypeScript file, line and context in GlitchTip and confirm the test exception message is absent. Repeat after a bundle-only update. Use the actual signed macOS and Windows installers for release acceptance.

## Retention checks

- **GlitchTip 7.0.1** — set `GLITCHTIP_EVENT_RETENTION_DAYS=30` for the service and its worker. This affects the whole instance. Review other projects and any pending configuration first. With cold storage off, verify partition maintenance removes an event older than the cutoff and keeps a recent event. Daily partition boundaries and worker timing can delay removal. `GLITCHTIP_FILE_RETENTION_DAYS` controls source files separately. Verify archive cleanup separately if cold storage is on.
- **OpenPanel** — verify the physical table, project IDs and existing rules with `SHOW CREATE TABLE events` in the OpenPanel ClickHouse database. For a MergeTree events table with no existing TTL, the following rule limits raw events to the two selected projects. Replace both placeholders with actual project IDs before applying. Preserve any pre-existing rules. TTL does not remove profiles, aggregates or backups.

```sql
ALTER TABLE events MODIFY TTL toDateTime(created_at) + INTERVAL 90 DAY
  DELETE WHERE project_id IN ('<dev-id>', '<prod-id>');
```

Check counts for each project before and after the background merge. In an isolated test database, `ALTER TABLE events MATERIALIZE TTL` with `mutations_sync = 1` forces the check. Verify a 91-day-old event disappears, an 89-day-old one remains and another project is unaffected. A dashboard date filter does not verify deletion.

## Run it locally

```sh
pnpm install --frozen-lockfile
pnpm --filter @moxxy/desktop-ipc-contract... build
pnpm --filter @moxxy/telemetry-relay test
node --env-file=/path/to/relay.env apps/telemetry-relay/server.mjs
```

`PORT` defaults to 4782 and `HOST` to `127.0.0.1`. A development desktop accepts `VITE_TELEMETRY_URL=http://127.0.0.1:4782/v1/events` and `VITE_ERROR_REPORTS_URL=http://127.0.0.1:4782/v1/errors`; `VITE_ERROR_REPORTS_ENVIRONMENT` (`development` or `production`) overrides the environment the build reports under.
