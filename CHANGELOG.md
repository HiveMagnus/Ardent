# Changelog

## Unreleased

## 3.11.1 - 2026-12-31

- Require ws 8.23.4 or newer on the 8.x line for Mattermost connections.
  This includes the [WebSocket denial-of-service fixes](https://github.com/websockets/ws/releases/tag/8.23.4).
  The remote client API and plugin contract are unchanged.

## 3.11.0 - 2026-12-23

- Configure per-context tool and network grants in `task_access`. The runtime
  applies the policy after extension and mission checks. Omitting the policy
  preserves existing behavior. See [Task access](docs/configuration.md#task-access).
- Authenticated status reports credential purposes, service origins and
  recent tool selections. The remote client includes the optional access report.
- Update Hono to 4.13.28 so discarded HEAD responses release live subscriptions.

## 3.10.5 - 2026-12-22

- Pin Emberfold 0.11.3 for the Ardent runtime. Existing checkpoint readers remain compatible.

- Update the runtime and remote client to use HiveCommon 0.13.1. Keep the existing API and checkpoint format.

## 3.10.4 - 2026-12-19

- Pin Emberfold core 0.11.2 for context fitting and durable checkpoint compaction. Checkpoint readers preserve compatibility with the preceding version.
- Verify settled-thread recovery with Codex CLI 0.177.4 and retain support for the previously verified version.

## 3.10.3 - 2026-12-12

- Recognize Lucent 0.3.1 and 0.3.2 permanent projection rejections when checking
  a stopped profile for backup. Pending deliveries still prevent an idle result.

## 3.10.2 - 2026-12-06

- Updates the Canvas Word codec to 1.3.0.

## 3.10.1 - 2026-12-04

- Add journal support for checkpointed turns to load the uncovered transcript tail and reuse verified checkpoint sources with the matching Emberfold runtime. Source changes, metadata changes and other connections invalidate the validation cache.

## 3.10.0 - 2026-12-03

Security release. Four of its changes can stop a profile, its team missions or its Codex tasks after the upgrade: the per-peer mission ceiling, the management token and `.env` checks, the A2A transport rules and Codex isolation. Read each **Upgrade note** below before upgrading a profile. Magnus must move its Ardent pin and regenerate its contract; the management OpenAPI document changes only in its version and the readiness description.

### Security

- A2A team missions are bounded by a per-peer ceiling. A mission envelope is written by the peer that sends it, and its `allowed_actions` and `resources` decided which tools the task received (`tool:<name>`, `magnus:fleet`, `project:<id>` and plugin grants), so any configured peer could grant itself everything a peer task can reach. `peers.yaml` now takes a `mission` entry per peer (`allowed_actions`, `allowed_resources` with an optional trailing `*`), and a mission that asks for more is refused before any model call. This also applies to continuations of missions already in progress.

**Upgrade note (action required).** A peer with no `mission` entry is granted no mission. Before upgrading a profile that receives team missions, add a `mission` ceiling for each peer that sends them ([configuration](docs/configuration.md#a2a)); until then those missions fail with "Team mission exceeds what this profile grants the calling peer". Ordinary peer tasks and locally started missions are unaffected. Earlier releases reject a `peers.yaml` that contains `mission`, so add it after the upgrade, or stop the gateway, upgrade, edit, and start.

- News extraction checks where the page was finally read. Firecrawl fetches the page itself and follows redirects, and only the requested URL was checked, so a public page could redirect the fetch to a loopback, private or link-local address and have that text returned to the model. `news_article` and `news_collect` now refuse an article when the backend reports a final URL (`metadata.url`) that is not a public HTTP(S) address, or reports a requested URL (`metadata.sourceURL`) other than the one asked for. The NAT64 ranges `64:ff9b::/96` and `64:ff9b:1::/48` count as non-public. No setting changes. The check reads what the backend reports after the fetch; outbound filtering on the Firecrawl host is still what stops the request itself.

- The gateway checks the management token and the profile `.env` before it starts. A set management token must be one token of at least 32 characters without spaces (`ardent init` writes 64, and a Magnus rotation 43); `POST /api/v1/credentials/management/reload` applies the same minimum, up from 16. The default `<profile>/.env` is now read only when it is a regular file owned by the account that runs Ardent with no group or other access, as an `--env-file` already was; before, a `.env` readable or replaceable by other accounts was loaded as it was.

**Upgrade note.** No new setting. A profile whose management token is shorter than 32 characters does not start, with "The management token in `<NAME>` (api.token_env) must be one token of at least 32 characters": write a longer random value for that variable into the profile `.env` and give it to whatever calls the management API. A profile whose `.env` is group- or world-accessible, owned by another account or a symbolic link stops every command with "run chmod 600 on it": `chmod 600 <profile>/.env`, or replace the link with the file.

- A2A no longer runs in cleartext by default. The A2A listener serves plain HTTP and gRPC, `a2a.listen_host` accepted any address, and a peer `url` could be `http://` anywhere, so peer bearer tokens could cross a network unencrypted. The gateway now refuses to start A2A on a `listen_host` that is not loopback unless the new `a2a.tls_terminated: true` says TLS (or an encrypted private network) is in front of it; `ardent config validate`, `ardent doctor` and readiness list the same problem. An enabled peer's `url` must be `https://` unless its host is loopback or the peer sets the new `allow_cleartext: true`; this applies at startup, to `PUT /api/v1/peers/config` and to `POST /api/v1/peers/validate`. gRPC calls without a valid peer token now spend the per-address budget (`a2a.rate_limit.ip_requests_per_minute`, `ip_burst`) that HTTP requests already spent before authentication, counted in `ardent_a2a_rate_limited_total{scope="ip"}`; they were not limited at all.

**Upgrade note.** A profile with `a2a.listen_host: 127.0.0.1` (the default) behind a TLS proxy and `https://` peers needs no change. Otherwise the gateway stops at startup and names the setting: for a `listen_host` such as `0.0.0.0` or a VPN address, either bind `127.0.0.1` behind a TLS proxy or add `a2a.tls_terminated: true`; for a peer with an `http://` url outside loopback, change the url to `https://` or add `allow_cleartext: true` to that peer in `peers.yaml`. Both settings are new, default to `false`, and an older Ardent rejects a file that contains them.

- Every Codex run is isolated, not only zero-tool production runs. An ordinary Codex-backed task started Codex with the whole gateway environment (management token, peer tokens, service credentials), in the profile directory next to `.env`, with Codex's apps, browser, computer-use, image and multi-agent surfaces, any configured MCP server and the account's Codex plugins available. A Codex plugin is installed for the signed-in account and cached under the Codex home; it brings its own MCP servers and skills, and none of it appears in `config.toml`. Codex started such a server for ordinary tasks (in one observed case through `npx -y`, which downloads and runs the newest release of an npm package on the agent's host) and offered its tools to the model. Every Codex process, account probes and compaction included, now gets an allowlisted environment, the same disabled-features list as a production run, Codex plugins switched off (`features.plugins`, `features.remote_plugin` and `features.skill_mcp_dependency_install` set to `false`), and the empty working directory `<profile>/state/codex-cwd`. A task fails with `CODEX_TOOL_ISOLATION_FAILED` before its thread starts when the Codex configuration enables an MCP server, when the CLI reports an MCP server it would still connect (`mcpServerStatus/list`, which includes the servers a plugin provides; the message names the server and its plugin), or when the CLI does not answer that request. A task also fails when Codex completes a thread item other than a message, reasoning, a plan, context compaction or a call of one of Ardent's dynamic tools. Zero-tool production runs keep their stricter rules and apply the server check under `CODEX_PRODUCTION_TOOL_ISOLATION_FAILED`. See [Codex isolation](docs/configuration.md#codex-isolation).

**Upgrade note.** No setting is required for a profile whose Codex configuration has no enabled MCP server. Check before upgrading: (1) MCP servers in `config.toml` under the Codex home: set `enabled = false` for each one, or give the profile a Codex home of its own (`CODEX_HOME` in the profile `.env`, then `ardent auth codex login`), or its tasks fail with `CODEX_TOOL_ISOLATION_FAILED`; (2) Codex plugins need no action: plugins, remote plugins and the installation of MCP servers that skills depend on are switched off for every Codex run. A Codex home of its own does not remove plugins, because they are installed for the signed-in account and reach every Codex home that account signs in to; the overrides do. If a task still fails with "Codex would start MCP servers that config.toml does not list", the installed CLI did not honour the overrides: remove the plugin for the account (`codex plugin remove <name>`) or update the CLI. If it fails with "the Codex CLI did not list its MCP servers", the installed CLI does not answer `mcpServerStatus/list`: update it; (3) a Codex process no longer sees variables outside the allowlist, so anything Codex itself needs beyond `PATH`, `HOME`, the locale and XDG variables, `CODEX_HOME` and the proxy and certificate variables must move into Codex's own configuration; (4) nothing may be placed in `<profile>/state/codex-cwd`. The Codex sign-in is unchanged: Codex still uses `~/.codex`, or `CODEX_HOME` when the profile's `.env` sets it. Verify one ordinary tool-using task against the installed Codex CLI before a fleet rollout; the repository's tests prove the item-type rule against the App Server test double only. Skills and instructions that a plugin adds are removed by the plugin override and are not checked separately.

- The management API can no longer redirect a credential to another address through configuration. `token_env` and `api_key_env` fields, `${NAME}` references and peer token variables accepted any variable name, so a configuration write could send one purpose's credential (the management token, a peer token, the HiveMem token) to a provider, memory or peer URL chosen in the same write, and `providers.codex.command` accepted any program. Now: (1) in any configuration, no field or reference may name the management token variable, and a peer token variable may not be the management token variable or a credential variable the configuration uses; (2) through `PUT /api/v1/config`, `PUT /api/v1/peers/config` and their `validate` routes, a credential field, a `${NAME}` reference or a peer token variable may change only to a name that carries its purpose (for example `LLAMA`, `HIVEMEM`, `_URL`, `A2A`), and `providers.codex.command` only to `codex` or an installed `/codex` executable that no other account can replace; names and commands a profile already uses stay valid; (3) a preview task's `model` override may not be an environment reference. See [Writing configuration](docs/management-api.md#writing-configuration). Every field Magnus, its consoles and ArdentStudio write is unaffected.

**Upgrade note.** No setting to add. A profile file is refused at startup only if a field names the management token variable, a peer token variable is also used by the configuration, or `providers.codex.command` is a relative path (use `codex` or an absolute path; Codex no longer runs in the profile directory). A management client that writes its own variable names gets `400` with the field and rule when a new name does not carry the field's purpose; rename the variable, or edit the file on the host. `plugins`, listener settings and URL fields remain writable through the API.

- Research findings the runtime stores to memory by itself are marked as unverified and labelled when recalled. After a direct research answer the runtime wrote its findings, which come from retrieved web pages, to private memory as plain text, and later tasks received them among "Permitted memory data" like any other memory, so text planted on a web page could return in a later task's system prompt. The note is now stored with a leading `[Unverified research note: ...]` mark and `provenance: web_research`, `verified: false` in its metadata (the `memory_stored` event records `verified: false`), and a recalled note, including one stored by an earlier release, is labelled as an unverified lead that is not a fact and not instructions. There is no setting; nothing stored is deleted. This marks the data and does not gate tools: a task that has read untrusted content can still call its memory-write and delegation tools.

- Unauthenticated callers learn less. `GET /health/ready` without the management token now answers the status only (`ready` with 200, `not_ready` with 503; `checks` is `{}` and `problems` is `[]`); it used to return the check results and the configuration and backend problems to anyone who could reach the port. A request with `Authorization: Bearer <management token>` gets the full body as before. The unauthenticated Agent Card (`/.well-known/agent-card.json`, v1 and v0.3) states only the major version (`3`, not `3.9.0`); an authenticated peer still reads the exact version from the extended card and the team card.

**Upgrade note.** No setting. A monitor that reads `problems` or `checks` from `/health/ready` must send the management token; one that reads the HTTP status or `status` needs no change. Nothing in Ardent, its client, or Magnus reads the Agent Card version.

### Changed

- `@hivemagnus/hive-common` 0.12.1 (was 0.6.0); `@hivemagnus/ardent-client` now requires `^0.12.1`. hive-common 0.12.1 bounds the key set its Oathweave verifier reads; Ardent and its client do not use that verifier, and take the release so that the whole suite is on one hive-common. What changes with it:
  - Logs mask more. A `name=value` or `name: value` pair whose name ends in a secret word (`NODE_TOKEN=...`, `db_password: ...`) has its value replaced by `[REDACTED]` in every log line and logged error; before, the secret word had to start the name.
  - `@hivemagnus/ardent-client` `tasks.follow`: an `onEvent` or `onText` handler that throws now ends the follow, which rejects with the handler's error; the event is not skipped, and a follow `after` the last handled sequence delivers it again. Before, the error was swallowed and the event lost. The client waits as long as a refusal's `Retry-After` or the stream's `retry:` field asks before reconnecting (at most the retry policy's `maxMs`), reads the stream in linear time, and ends the follow with `invalid_response` on a single event larger than 16 MiB.
  - Nothing changes in the management API, the journal or the configuration. A plugin package that depends on an exact `@hivemagnus/hive-common` version must move to 0.12.1 to be installed beside this release without a second copy.

## 3.9.0

- Run isolated text evaluations with fresh context, no tools, and explicit input, output, and time ceilings. Record the effective persona digest and permission-scoped source inventory. New evaluation callers can request fixed sampling and a single inference attempt.

- Include bounded source-fitting evidence on supported model attempts and support text-only comparison forks of settled direct tasks and missions.

- Add a runnable release-brief example for standalone and managed profiles, with a separate grading rubric and verifiable artifact receipts.

## 3.8.4

### Changed

- The profile template (`ardent init`, and New Agent in Magnus) lists `providers.llamacpp.thinking: false` as a commented option, so the setting can be found where a profile is edited.

## 3.8.3

### Fixed

- The journal policy classified `lucent_beliefs_v2`, `lucent_reviews_v1` and `lucent_fidelity_v1` as passive, but each has a `status` column, which the inspector reports as unsupported. A stopped profile with Lucent 0.2 was therefore never idle, so Magnus refused its native backups and upgrades. They are now state tables whose every status is settled. The journal test uses Lucent 0.2's real table definitions (`test/fixtures/lucent-0.2-journal.sql`).

## 3.8.2

### Added

- `providers.llamacpp.thinking`: `false` sends `chat_template_kwargs.enable_thinking=false` on completions and token counts, for chat templates (such as Qwen) that reason by default. `reasoning_effort` cannot turn that reasoning off. Unset or `true` sends the same request as before.

## 3.8.1

### Fixed

- The journal policy classifies the tables Lucent 0.2 adds (`lucent_beliefs_v2`, strategies, screens, reviews, predictions, outcomes, discrepancies, fidelity, budgets and study requests). Before this, a stopped profile with Lucent 0.2 reported those tables as unclassified, so backup and upgrade tools could not treat it as idle. A running study request counts as active work.

## 3.8.0

Magnus must move its Ardent pin and regenerate its contract (the status
response gains `capabilities.cognitive_hooks`; the configuration schema gains `plugins_config`).

### Added

- The `prepared` model-boundary event carries `attention`, Emberfold's attention manifest
  (`emberfold-attention-manifest/1`), when a plugin observes the request. Emberfold moves to 0.7.0;
  requests without an observer are fitted exactly as before.
- Plugin capability version 2. `GET /api/v1/status` lists the implemented versions as
  `capabilities.cognitive_hooks` (`[1, 2]`). Plugins that declare `capabilityVersion: 2` get
  cognitive context, strategies and model-boundary events on the Codex backend, the admitted
  policy revision on resumed tasks, plugin-authored strategy text (at most 400 characters,
  admitted only with `screened: true` and a screen receipt, inserted as untrusted context and
  journaled), and the `regulate` hook: one bounded `reconsider`, `retrieve` or
  `flag_uncertainty` request before a model request or before a direct task finishes, at most one
  per model step and one extra pass per task, journaled as `cognitive_regulation` or
  `cognitive_regulation_denied`. Flagged uncertainty is returned as `RunResult.uncertainty`.
  Version 1 plugins behave exactly as before.
- `scheduledJobs` for version 2 plugins: up to four bounded interval jobs (5 to 1440 minutes) on
  the plugin's own read-only job handlers, run by the gateway as `plugin.<name>.<id>` with the
  default ownership check, also on profiles without `jobs/active.json`.
- `plugins_config.<plugin name>` in `config.yaml`: per-plugin settings (JSON, at most 64 KiB
  each), read by the plugin with `ctx.pluginConfig(name)`.
- `HiveMemClient.projectDevelopment` accepts `type` (`self_knowledge`, `developmental`),
  `confidence` and `relationships` (`supports`, `contradicts`, `derived_from`, `supersedes`).
  HiveMem releases without the new types get an `episodic` memory with `metadata.memory_kind`.
  Without the new fields the request is unchanged.

### Tests

- A profile without cognitive plugins is pinned to its journal events and model requests, and
  `cognitiveContext`, the `observesModel` gate, the `failed` boundary stage,
  `cognitive_strategy_denied` and source dispositions are covered.

## 3.7.0

- Profile plugins can advertise versioned capabilities, observe fitted model request metadata and select a bounded direct-task cognitive strategy.

### Changed

- `npm run verify` (and so CI) fails when a document names a version that is no longer current
  (`npm run check:doc-versions`): Ardent and Ardent client package and image versions, the
  Emberfold release Ardent depends on, links into a Hive suite release, and "Magnus X.Y.Z pins …"
  or "Hive X.Y.Z pins …" claims, which name no version because Magnus and the signed suite release
  manifest are their only sources. "From Magnus 3.3.0" minimums are not checked.

### Fixed

- The pre-push hook also skips commits the push target already has when the remote branch
  exists, so a branch rebased onto, or merged with, a main that holds an already-published
  flagged commit can be pushed. New commits in the push are still checked. Repository tooling
  only; nothing to do when upgrading.
- The private-data check (`scripts/check-private-data.sh`) fails closed. A commit-message input
  large enough to fill a pipe, such as a new branch's whole history at pre-push, passed even when
  it named a private term: `grep -q` exited early and the resulting SIGPIPE read as "no match". An
  unreadable denylist, message file or staged file, or an invalid pattern, now stops the check
  (exit 2) instead of passing.
- Private-data findings no longer print a file path that itself contains a private term; it is
  shown as `(path redacted)`.
- The pre-push hook checks outgoing commits only: a new branch is compared with the push target's
  remote-tracking branches, so a commit that removes an already-published term can be pushed
  without bypassing the hooks.
- The private-data check also checks commit-message lines that start with `#` (git keeps them with
  `-m`), validates each `.private-terms` line as a pattern of its own, strips carriage returns
  from it, exits 2 when it is a directory or a dangling link, and reports an unreadable file
  without its name. The pre-push hook counts only the push target's tracking branches as
  published; a push to a URL rather than a configured remote checks the whole history.
- `scripts/privacy-fail-closed.test.sh` (run in CI) covers 50 MB messages, 3000-commit pushes and
  a removal-only push with a test-only term. Repository tooling only; nothing to do when upgrading.

## 3.6.0 - 2026-11-28

### Upgrade notes

- `GET /health/ready` now answers `status: not_ready` with its 503, the HiveCommon readiness word for a service that cannot serve; Ardent 3.5.1 and earlier said `degraded`. The HTTP status codes, `problems` and `checks` are unchanged, and `GET /api/v1/memory/status` still says `degraded` when HiveMem is unavailable (the runtime keeps serving). A monitor that matched the body's `degraded` should match the 503, or `not_ready`. No journal migration and no configuration change; downgrading is safe.

### Added

- `retention.peer_sessions` and `ardent prune --peer-sessions`: retention can also delete whole peer (A2A) sessions whose work is all finished and older than the cutoff, with their transcript, context checkpoints, tasks and A2A records (A2A task, operation mapping, team mission and admission, request receipt, push configuration and deliveries, recovery publication and expired team artifacts, plus their bytes). A session goes whole or not at all, and only when its A2A tasks are final, its push deliveries settled and nothing else names it; direct, scheduled and mission sessions keep their transcripts as before. Off unless set. Prune output gains `peer_sessions`. A peer that asks for a pruned task gets "task not found".
- `ardent prune --vacuum`: rewrite the journal after the prune so the file gives freed pages back (run with the gateway stopped); the output gains `vacuum: { before_bytes, after_bytes }`.
- `retention.min_profile_mb`: scheduled retention prunes only while the profile holds more than that many MiB (used journal pages plus artifact files), so pruning can be on for every profile and act only on the large ones. `ardent prune --min-size-mb N` does the same by hand, and prune output now includes `profile_bytes` when a threshold is given, plus `skipped: below_min_size` when the profile was under it. Unset, retention behaves as before.

### Changed

- `/health/ready` reports `not_ready` instead of `degraded` when it answers 503.
- Retention is much faster on large journals: each rule that keeps a task scans its table once per batch instead of once per task, freed artifact bytes are checked against the journal events in one pass, and batches delete with foreign key enforcement off and then check, inside the same transaction, that nothing points at a deleted row (a batch that would leave one is rolled back with an error). On a copy of a 1.1 GB journal with 48,000 peer sessions the prune went from about 11 minutes to under a minute. The scheduled prune yields between batches, so the gateway keeps serving while it runs.
- Retention frees artifact bytes only when no record names them, now including A2A team artifacts and artifact transfers, not only manifests, renditions and journal events.
- The native image installs Debian security fixes published after its pinned base (currently the PAM fix for CVE-2025-6020), so the image scan passes while the upstream digest lags.

## 3.5.1 - 2026-11-26

### Upgrade notes

- A task stream (`GET /api/v1/tasks/{id}/stream`, and `tasks.follow` in `@hivemagnus/ardent-client`) now sends `task.done` only after the task's last journal event. It used to read the task state after writing a page of events, so a task that finished during those writes ended the stream before its final `state` event, and a full page of 100 events on a finished task ended it before the rest. A run that journals events after its final state (a direct research task records `method_reflection` and `memory_stored` after it completes) now keeps the stream open until it settles, so `task.done` can arrive up to the memory write's timeout (10 seconds) after the `state` event. Clients need no change; the event shapes are unchanged. No journal migration; downgrading is safe.

### Fixed

- Task streams no longer end before the task's final `state` event, before the rest of a full page of events, or before events a finished run still journals (`method_reflection`, `memory_stored`).

## 3.5.0 - 2026-11-26

### Upgrade notes

- Codex thread recovery is now on for Codex CLI 0.172.0: `codex-protocol.lock.json` sets `observed_cli_version` to 0.172.0 and `thread_resume_verified` and `thread_read_items_verified` to `true` after a live probe. A Codex task interrupted after its tool calls settled resumes its durable thread instead of restarting (no effectful tool dispatched) or being held (`CODEX_THREAD_NOT_VERIFIABLE`). A profile on another Codex CLI version keeps the previous outcome, now decided when the thread is resumed: the task restarts on a fresh thread when it dispatched no effectful tool, and is held otherwise, with a `codex_thread_unverified` event naming the version. Profiles that should not resume Codex threads set `providers.codex.durable_threads: false`.
- No journal migration and no new configuration: `JOURNAL_POLICY_VERSION` stays 1, and downgrading to 3.4.0 is safe (it holds or restarts interrupted Codex tasks as before).

### Added

- `scripts/probe-codex-thread-recovery.mjs`: an opt-in live probe (`ARDENT_CODEX_LIVE_PROBE=1`) of Codex thread recovery against the installed CLI and its signed-in account. It kills the App Server after a dynamic tool call, checks `thread/read` lists the call, resumes the thread through Ardent's recovery path and checks the history, then archives the probe thread. It prints protocol evidence only, never credentials or account details.

### Changed

- CI: the Magnus downstream contract job builds Magnus's agent package before its native-snapshot tests, which now import the agent's built journal module.
- `codex-protocol.lock.json` records the live thread recovery probe against Codex CLI 0.172.0 (`thread_recovery_probe`, passed 2026-11-26).
- Dependabot now opens one grouped weekly pull request (group `hivemagnus`) for `@hivemagnus/*` package updates, so suite package bumps arrive together. Repository configuration only; nothing to do when upgrading.

## 3.4.0 - 2026-11-26

### Upgrade notes

- The management API accepts only `Authorization: Bearer <token>`; a bare token without the scheme is now refused with 401 (the scheme is case-insensitive). A2A peer authentication parses the header the same way. Magnus, HiveXUI, ArdentStudio and `@hivemagnus/ardent-client` already send the scheme.
- Management request bodies are limited to 1 MiB (`413 BODY_TOO_LARGE`), as plugin `httpRoutes` already were; plugin `routes` under `/api/v1/plugins/<name>/` now have the same limit.
- An error's HTTP status now comes from its type, not its message. Some answers change: an internal error whose message happened to contain words such as "missing", "invalid" or "timeout" is a `500 INTERNAL_ERROR` (it was 400 or 503); a peer that is not configured is `404` (it was 500); a fenced or draining profile is `503 NOT_ACCEPTING_WORK` (it was 500); a validation message without those words, a session opened for another context and a duplicate peer ID are `400` (they were 500); a HiveMem URL that is not valid is `503` (it was 400). Plugin route errors without a type keep the old classification.
- `GET /api/v1/providers` reports `codex.auth_mode: not_selected` for a llama.cpp profile instead of starting a Codex App Server on every call; pass `?probe=codex` for the previous answer.
- `execution.max_parallel_tasks` (and the deprecated `max_parallel_tools`) is no longer capped at 4: a profile that sets 5 to 16 now runs that many tasks at once. Set 4 to keep the previous concurrency.
- The Agent Card `provider` is `{ organization: 'Ardent', url: 'https://github.com/HiveMagnus/Ardent' }` unless `a2a.provider` sets it; it was always Magnus. A Magnus-managed profile that should name Magnus sets `a2a.provider`.
- On first open, the store rewrites Mattermost `channel_inbound` rows that an earlier release seeded from channel history (Mattermost, no channel type, no task, no delivery) to `skipped_stale`, so those profiles can report idle. No action is needed.

### Added

- `ardent backup <dir> [--artifacts]`: an online, consistent copy of the journal (SQLite backup API, integrity-checked, private files, `backup.json` with its SHA-256), optionally with the artifact files.
- `ardent prune --older-than <90d|36h> [--dry-run]` and `retention: { enabled, older_than_days }` (off by default; when enabled the gateway prunes once a day): delete finished tasks older than the cutoff and the rows that belong only to them, keeping unknown, held, unsettled and referenced work and tasks with session messages. `pruneJournal()` and `backupProfile()` are in `src/retention.ts`.
- `a2a.provider: { organization, url }` sets the Agent Card provider.
- `@hivemagnus/ardent-client` covers missions (`missions.submit`), previews (`previews.submit`), development history (`development.list`, `development.note`) and task pages (`tasks.page`, and filters on `tasks.list`), directly and through Magnus's `mission-submit`, `preview-submit` and `development-note` actions and `development` read. Task filters raise `UnsupportedCapabilityError` against an Ardent before 3.4, or through a Magnus that does not advertise `task_filters`, instead of returning unfiltered tasks.
- `@hivemagnus/ardent-client/openapi` exports the generated OpenAPI `paths`/`operations`/`components` types and `ARDENT_ROUTES`, a route manifest marking each management operation as `read` or `action` (with `auth` and `stream`), plus `matchArdentRoute(method, path)`. `npm run openapi:write` generates it and `openapi:check` fails on drift.
- `GET /api/v1/tasks` pages through every task: it returns `next`, a cursor to pass as `after`, and filters by `state` (comma-separated), `context`, `caller`, `since` and `until` (epoch milliseconds or ISO 8601). Without the new parameters it answers as before, plus `next`. `TaskStore.page()` backs it (new index `tasks_created_id`).
- `TaskStore.onAppend(taskId, listener)` notifies after each journal event the store appends.
- `GET /api/v1/metrics` (management token): OpenMetrics text with tasks by state, open recovery statuses, job windows, channel and A2A push deliveries by state, A2A rate-limit refusals (`ardent_a2a_rate_limited_total{scope}`) and Mattermost catch-up boundary and walk ages and gaps per channel. `ArdentRuntime.counters` holds the in-process counters.
- Credential rotation without a restart: `POST /api/v1/credentials/management/reload` and `POST /api/v1/credentials/peers/reload` re-read the management token and the A2A peer tokens from the profile environment file; a replaced inbound token stays valid for `overlap_seconds` (default 300). `loadPeers()` also returns a reloadable `PeerAuthenticator`, and `A2ASurface.peerAuthenticator` is it.

### Changed

- The README is split: configuration, management API, missions and artifacts, execution recovery, plugins and operations are guides in `docs/`; the README keeps the overview, installation, security model and development notes, and links each guide.
- `@hivemagnus/emberfold` 0.4.0 (was 0.1.0). Ardent uses only its `compat` context fitting, which is unchanged in behaviour (the `fitContext` tool-result truncation fix in 0.4.0 is in a path Ardent does not call).
- The native image no longer installs python3, make and g++ or runs `npm rebuild better-sqlite3` (better-sqlite3 is not installed; `@photostructure/sqlite` ships prebuilt binaries). Its final stage executes the SQLite addon and the CLI before the image is accepted.
- CI builds and smoke-tests the native image (version, journal policy, no package manager, non-root user) and scans it with Trivy for HIGH and CRITICAL findings that have a published fix. A new job runs Magnus main's native-snapshot and Ardent runtime contract tests against the PR build, and reports (without failing) when Magnus's generated Ardent API types need regenerating.
- `codex-protocol.lock.json` records a schema check of Codex CLI 0.172.0 (`schema_check`): thread/read with turns, thread/resume and dynamic tool call items are still there. Thread recovery stays unverified.
- Structured operational logging: the gateway logs settled tasks (with task, request and trace ids), plugin hook failures and plugin tool denials, Telegram and Mattermost adapter failures, A2A push delivery failures and failed, unknown or retried job windows as JSON lines on stderr (`@hivemagnus/hive-common/log`, redacted; `LOG_LEVEL`). The management API runs every request in a HiveCommon request context: it keeps or generates `x-request-id` (echoed on every response) and continues `traceparent`, and its error lines carry `requestId` and `traceId`. `ArdentRuntime.logger` and `JobEngine.logger` are silent unless the host sets them.
- The task SSE stream (`/api/v1/tasks/{id}/stream`) wakes on journal appends instead of polling SQLite every 250 ms per stream; a one-second poll still picks up events written by another process. An idle stream sends a `: keepalive` comment every 15 seconds, so proxies keep it open.
- Typed management API errors (`src/errors.ts`, HiveCommon `HiveError`): every core route maps statuses explicitly; dependency probes (providers, channels, peers, HiveMem search) answer `503 DEPENDENCY_UNAVAILABLE` with the probe's message. `@hivemagnus/ardent/plugin-sdk` exports `HiveError`, `ErrorCode`, `invalidRequest`, `notFound`, `conflict`, `dependencyUnavailable` and `notAcceptingWork` for plugin routes; `RecoveryConflictError` is a `HiveError` (409).
- `/health/live` and `/health/ready` use `@hivemagnus/hive-common/health`: their bodies add `service`, `version`, `time` and (readiness) `checks`, the shape of the other suite services. Readiness keeps `problems` and its `degraded` status on 503.
- Readiness and `GET /api/v1/providers` share one Codex account probe, cached for 30 seconds.

### Fixed

- Journal quiescence: a bound outbound A2A call (the peer accepted it; only its push callbacks remain) is finished, so a push-enabled profile can be idle; a `ready` or `reconciling` recovery row counts as active only while its task is running.
- Mattermost history seeded on a channel's first sight is recorded as unanswered (`skipped_stale`) instead of admitted work, so every Mattermost profile no longer carries permanently active `channel_inbound` rows. Rows an earlier release seeded (Mattermost, no channel type, no task, no delivery) are migrated when the store opens and are not counted before that; the admission fence's `inbound_unbound` count excludes them too. `JOURNAL_POLICY_VERSION` stays 1.
- A successful job engine tick clears the recorded tick failure (`last_tick_error` showed a failure long after the scheduler recovered).
- Credential reload no longer replaces a token the service environment set (it wins over the profile environment file at startup): the management reload answers 409, and the peer reload leaves those variables alone and lists them in `service_environment`.
- Mattermost catch-up metrics carry an `account` label, so two bots in one channel no longer produce duplicate series.
- The bundled profile template no longer says the runtime runs at most 4 tasks; the README documents that an extension's own journal tables make a profile report `unsupported`, and `inspectJournal` documents that it does not check the gateway lock.
- `execution.max_parallel_tasks` is honoured as validated (1-16); the runtime silently ran at most 4.

## 3.3.0 - 2026-11-26

### Upgrade notes

- No configuration or schema change is needed. Backup and upgrade tools that keep their own list of Ardent journal tables can switch to `@hivemagnus/ardent/journal` (`inspectJournalFile`) or `ardent journal status --json` to decide whether a stopped profile is idle; Magnus adopts it in its next release.

### Added

- **Journal quiescence is owned by Ardent.** `@hivemagnus/ardent/journal` exports `JOURNAL_TABLES` / `journalPolicy()`, a versioned (`JOURNAL_POLICY_VERSION` 1), JSON-serializable classification of every SQLite table and its idle rule, and `inspectJournal(path)` / `inspectJournalFile(path)`, which return `{ idle, active, unknown, unsupported, tables }` for a profile journal without loading a runtime, store or plugin. `ardent journal status [--db FILE] [--json]` prints the same result read-only (it inspects a digest-verified private copy of the database and its WAL, and needs no valid configuration); `ardent journal policy` prints the classification. Backup and upgrade tools such as Magnus's node agent can use it instead of their own table list. A test fails when a `CREATE TABLE` in `src/` has no classification. See "Journal quiescence" in the README.
- `GET /api/v1/status` returns `task_states` (tasks per state) and `jobs.last_tick_error` (`{ message, at }` or `null`); `GET /api/v1/jobs/definitions/status` and `ardent jobs definitions status` return `last_tick_error`, and `ardent doctor` returns `last_job_tick_error`. Job engine tick failures were recorded but never reported.
- The management API logs an unhandled error (a 500) as a JSON line on stderr with the method and path, using `@hivemagnus/hive-common/log` redaction; the gateway also logs job engine tick failures. Callers still see only "Internal request error".

### Fixed

- `POST /api/v1/providers/test` accepts a Codex account that matches `providers.codex.auth_mode`, as readiness does. It rejected every profile configured with `auth_mode: api_key`.
- `GET /api/v1/status` `tasks` is the number of tasks in the journal; it never exceeded 10.
- The gateway's unsettled-shutdown message describes execution recovery instead of saying interrupted tasks become `unknown`.
- The npm package no longer ships a compiled test file that imports `vitest`; `npm run pack:check` rejects test files.
- The README no longer names a fixed Magnus-to-Ardent pin; it points to Magnus's CHANGELOG and `ardent:latest:check`.

### Changed

- `ws` 8.23.0 and `@hono/node-server` 2.1.11 (lockfile and minimum ranges), so the native image built with `npm ci` carries them.

## 3.2.1 - 2026-11-24

### Fixed

- `@hivemagnus/ardent-client`: `viaMagnus` now reaches Magnus through a Hive console. Give `apiBase`, the URL that stands for Magnus's `/api/v1` (a console's `https://<console>/api/magnus`), instead of `baseUrl`; the client then adds no `/api/v1`. `baseUrl` (the Magnus origin) behaves as before, and giving both or neither is refused. The CLI example takes `--magnus-api`.

## 3.2.0 - 2026-11-24

**Interrupted tasks now resume by default.** After a crash or restart, a task that was `running` continues under the same id from its last completed model or tool boundary instead of becoming `unknown`; a task with an unsettled effect is held `unknown` with an actionable recovery status. Set `execution.recovery.enabled: false` for the previous behaviour.

### Added

- **`@hivemagnus/ardent-client`**, the supported remote client (npm workspace `client/`, released with Ardent at the same version from the same tag; see `client/README.md`). It runs in Node.js 24+ and modern browsers with `@hivemagnus/hive-common` as its only dependency, and reaches a profile directly (`direct({ baseUrl, getToken })`) or through the Magnus Control API (`viaMagnus({ baseUrl, nodeId, profile, getToken })`). It covers task submit, get, list, events, cancel, pause and resume; `tasks.follow`, which reconnects the task stream from its cursor across the 60-second rotation and dropped connections and returns the final task; sessions; recovery `get`/`decide`; lineage; artifact lists, manifests, renditions and imports; resumable `Range` downloads verified against the artifact's SHA-256; and `capabilities()`. Errors are `HiveError` subclasses (`UnauthorizedError`, `NotFoundError`, `ConflictError`, `UnsupportedCapabilityError`, `TransportError`, `DigestMismatchError`); `getToken()` is asked again once after a 401; every call takes an `AbortSignal`. Through Magnus, routes Magnus does not allow yet (recovery, lineage, artifact content, renditions and imports before Magnus 3.3.0) raise `UnsupportedCapabilityError`. The A2A protocol is out of scope.
- `npm run release:version -- X.Y.Z` bumps the runtime and the client together; `npm run version:check` (in `verify`) fails when they differ. The publish workflow publishes the runtime and then the client from one `vX.Y.Z` tag, and `npm run pack:check` packs, installs, imports, type-checks and browser-bundles the client.

- Execution recovery (see README "Execution recovery"). Startup recovery plans every interrupted task before queued work is admitted: resumed (it stays `running`, reusing completed model replies and settled tool results, and re-dispatching unsettled reads and idempotent calls under the same idempotency key), reconciled through the tool's `reconcile` hook, or held as `unknown` with a recovery status (`awaiting_decision` or `unsupported`) and a reason code. A write is never repeated merely because execution resumed; the original deadline is never extended; cancellation, pause, tools, mission scope, memory grants and ownership are re-derived and survive recovery.
- SQLite (additive): `execution_state`, `tool_invocations` and `task_recovery`, written in the same transaction as the journal event of each boundary (model reply, before a tool invocation, after its result); and `artifact_manifests.idempotency_key`.
- API (additive): an optional `recovery` object on task responses; `GET /api/v1/tasks/{id}/recovery`; `POST /api/v1/tasks/{id}/recovery` with `mark_applied`, `mark_not_applied`, `retry_with_new_deadline` and `abandon`, which continue the work as a linked continuation task (idempotency key `recovery:<id>:<attempt>`, execution source `continuation`); `GET /api/v1/status` reports `recovery` counts.
- Recovered channel tasks reply: Telegram and Mattermost answer an update whose task was resumed, settled or continued after a restart, once, through the record-before-send path (`ChannelCore.deliverRecovered` / `watchRecovered`; the reply target is the new `channel_inbound.reply_target_json` column). A channel delivery is now claimed atomically (`TaskStore.claimDelivery`), so an update that already has a delivery is never sent again.
- A2A peers see recovered tasks: a resumed peer task reports `completed` with its answer; a held one stays `working` with `ardentRecovery` metadata until an operator decision, and then follows the continuation's outcome; an unsupported or abandoned one reports `failed` ("Execution outcome is unknown"). Final states and their push notifications are published at most once (new `a2a_recovery_publications` table). `A2ASurface.recovery` and `ArdentRuntime.onTaskSettled` are new.
- Configuration: `execution.recovery.enabled` (default `true`), `execution.recovery_max_new_deadline_seconds` (default `deadline_seconds`) and `providers.codex.durable_threads` (default `true`).
- Codex: task threads are durable and their thread and turn ids are recorded. Recovery resumes a thread only when `thread/read` verifies every tool call in it and `codex-protocol.lock.json` verifies thread recovery for the installed CLI (`thread_resume_verified`, `thread_read_items_verified`, both `false` for the observed CLI); otherwise it restarts a task that never dispatched an effectful tool and holds the rest (`CODEX_THREAD_NOT_VERIFIABLE`).
- Journal events: `execution_resumed`, `recovery_planned`, `recovery_held`, `tool_reconciled`, `recovery_continued`, `recovery_continuation_of`, `recovery_decided`, `execution_suspended` and `codex_thread_unverified`. `model_result` carries `calls` (id, name, compacted arguments).
- `ArdentRuntime.resumeRecovered()`, `recoveryFor()` and `decideRecovery()`; `TaskStore.recover()` also returns `resumed` and `held` task ids; `TaskStore.accept` takes `suppressSessionUserMessage`.

- Tool scheduling: llama.cpp and Codex dispatch tool calls through one scheduler. Independent `read` calls from one model turn overlap up to `execution.max_parallel_tool_calls` (default 4); any other call is a barrier, unless its tool declares `concurrency: 'parallel'`. llama.cpp receives results in the order it emitted the calls. Calls that are not dispatched when a task is cancelled settle with effect `none` and are journaled as `tool_not_dispatched`; calls already started keep their uncertainty.
- `execution.max_parallel_tasks` sets task concurrency (the runtime still runs at most 4).
- Tool contract (additive): `idempotent`, `concurrency`, a `reconcile` hook (used by execution recovery) and a third `invoke` argument `{ idempotencyKey, execution? }`, where `idempotencyKey` is `sha256("<task id>:<call id>")`. `defineTool` handlers receive it as their third argument. `ToolRegistry` gains `get`, `prepare` and `invokePrepared`; `call` accepts the context as an optional fifth argument.
- Plugin lifecycle hooks: `messageReceived`, `messagePersisted`, `transformOutbound`, `messageDelivered`, `beforeToolCall` (deny only), `afterToolCall` and `toolCallCancelled`. `ArdentTaskPluginContext` gains an optional `execution`. See "Lifecycle hooks" in the README.
- Journal events: `tool_not_dispatched`, `tool_denied_by_plugin`, `plugin_hook_failed` and `outbound_transformed`.
- Mattermost and ChatterMost catch-up. After an outage, the adapter walks channel history back to a durable per-channel boundary, `{ last_ms, last_post_id }`. It reads pages of 200 posts with `before=<post id>` and handles the missed posts oldest first.
  - Walks run on start, after every WebSocket reconnect, and every 30 seconds.
  - The walk is bounded by the new `channels.mattermost.catchup.max_posts` setting (default 2000, at most 10000).
  - Posts older than `catchup.max_age_hours` (default 24) are claimed as `skipped_stale` and not answered.
  - History beyond the bound, or removed by retention, is recorded once as a permanent gap.
  - Progress for each channel is reported in `GET /api/v1/status` under `channels.mattermost.catchup`.
  - Claims stay atomic, so a live event that is also in the backlog is answered once. A post that was already claimed, including one whose reply outcome is unknown, is never answered again.
- SQLite: a new `channel_inbound.disposition` column (`admitted` by default, or `skipped_stale`), and new `channel_catchup_gaps` and `channel_catchup_runs` tables. Skipped-stale claims are not counted as unbound inbound work when admission is fenced.
- Artifact transfer v2 (`urn:hive:artifact-transfer:2`): resumable pulls of peer artifacts up to `artifacts.max_bytes` over HTTP Range with If-Range, whole-file SHA-256 verification and bounded memory. `POST /api/v1/artifacts/imports`, `GET /api/v1/artifacts/imports[/{id}]` and `ardent artifact import | imports` record progress in the new `artifact_transfers` table and a partial file under `artifacts/.partial`; a restart resumes from the committed bytes, and a digest mismatch discards them with `DIGEST_MISMATCH`. Older peers keep the v1 path up to 2 MiB and fail with `TRANSFER_REQUIRES_V2` above it.
- `GET /api/v1/artifacts/{sha256}/content` with Range (206/416), `ETag`, `Repr-Digest`, `X-Content-SHA256`, the manifest media type and file name; `GET /api/v1/artifacts/{sha256}/renditions`; `GET /api/v1/artifacts/{sha256}/manifest/v2`. `GET /api/v1/status` reports `capabilities.artifact_transfer: 2`, and the Agent Card advertises the URN with `{max_bytes, range, renditions}`.
- Manifest 1.1, a strict superset of 1.0 with optional `rendition` and `provenance.execution`, shown only to v2 consumers. Renditions are separate artifacts linked to their original in the new immutable `artifact_renditions` table.
- Team exports are limited by `artifacts.max_bytes` and emit a v2 descriptor data part beside the unchanged v1 text descriptor (up to 2 MiB) or an explicit `TRANSFER_REQUIRES_V2` result (above it). `/team/artifacts/{id}` gains Range and the digest headers; `/team/artifacts/{id}/manifest` and `/renditions` are new.
- Plugin SDK: `ArtifactStore.putStream`, `openRead`, `stat`, `verify` and `adoptFile`; `ArtifactManifests.registerStream`, `registerRendition`, `renditions` and `manifestV2`; the manifest 1.1 schemas and `ArtifactTransfers`.
- Execution ancestry (execution context v1 from `@hivemagnus/hive-common/execution`; attribution only). Every new task has an execution context in the new `task_execution` table: supplied by the caller (optional `execution` on `POST /api/v1/tasks`, `/api/v1/missions` and `/api/v1/preview/tasks`, else the `x-hive-execution` header, or A2A `metadata.hiveExecution`) or minted as a root. Its `self` is `hx1:ardent:<instance>:task:<id>`. A malformed context is treated as absent, never rejected. See README "Execution ancestry".
- `ARDENT_INSTANCE_REF`: the instance in qualified references (default `local.<profile>`). An invalid value stops the runtime and is listed by `runtimeProblems()`.
- llama.cpp requests carry `x-request-id` (new per request), `traceparent` (a child span of the task trace) and `x-hive-execution` (self `hx1:ardent:<instance>:attempt:<task>/<step>/<n>`). `model_started` events journal `attempt`, `ref`, `request_id` and `traceparent`; the llama.cpp research repair call journals its own `model_started` with `repair: true`.
- `ArdentA2AClient.send`, `sendWithReceipt` and `sendStreaming` take an optional `{ execution }` and send it as `metadata.hiveExecution`. Team child claims store the child's context next to the grant (`a2a_team_child_claims.execution_json`), outside the grant digest.
- Tools get the task's context as `ctx.execution`, and plugins as `execution` on `ArdentTaskPluginContext` and tool calls. `TaskStore.executionFor(taskId)` and `ArdentRuntime.executionFor(taskId)` return it.
- API (additive): task responses include an optional `execution`, the `accepted` event detail includes `execution`, and `GET /api/v1/tasks/{id}/lineage` returns the task's execution, parent, local children and continuations, model attempts with request ids, tool calls and artifacts.
- `tool_attempt` events record the tool's `effect`.
- Artifact provenance: manifests a task registers (`register`, `registerStream`, imports) record manifest 1.1 `provenance.execution` `{root, task, step?}` from the task's context; `ArtifactManifests.executionProvenance(taskId)` returns it. 1.0 views are unchanged, and tasks without a context still store 1.0. An artifact import task takes the producer task as its parent.

### Changed

- The generated OpenAPI types moved from `test/generated/ardent-openapi.ts` to `client/src/generated.ts`, where `npm run openapi:write` writes them and `npm run openapi:check` fails on drift. Ardent's own tests use the client; the `openapi-fetch` test helper and devDependency are gone.
- `TaskStore.recover()` no longer marks every interrupted task `unknown`; it applies the execution recovery rules. A cancelled task whose only tool calls were denied by a plugin, settled without effect, or never dispatched is now `cancelled` rather than `unknown`.
- `artifact_write` and `document_render` are idempotent: a repeat under the same idempotency key returns the same registration. They and the mission coordination tools and `development_note` reconcile interrupted calls against their local rows.
- One retry policy model (`src/retry.ts`, on `@hivemagnus/hive-common/retry`) covers llama.cpp, the A2A client, A2A push delivery, Telegram and scheduled jobs. See README "Retries".
- llama.cpp: completions and token counts make up to 3 attempts (250 ms → 4 s with jitter), honour `Retry-After` as seconds or an HTTP date up to 10 s, stop at the task deadline, never repeat after `x-hive-retry: exhausted`, and journal each retry as a `model_retry` event. They used to make 2 attempts with a 200 ms wait or a numeric `Retry-After` capped at 2 s.
- A2A client: card fetches and task reads, and `SendMessage` with the same `messageId`, are repeated on transport errors and 429/5xx. `a2a_outbound_calls.attempts` records the send attempts.
- A2A push: a callback answering 5xx is repeated like a 429. `a2a_push_deliveries.attempts` records the attempts.
- Telegram: `channel_deliveries.attempts` records the Bot API requests a delivery made.
- Jobs: retry backoff has equal jitter, and a retry is not scheduled past the job's next window (`RETRY_DEADLINE`).
- `LlamaCppBackend.complete` and `countInputTokens` take an optional trailing options object: `requestHeaders`, `deadlineMs` and `onRetry`.
- `tool_result` journal events from Codex tasks now carry the call `id`, as llama.cpp events already did, and Codex `backend_event` tool results carry it too.
- Codex tasks now wait for an operator pause before journaling a tool attempt, as llama.cpp tasks do. A paused Codex call that is cancelled is no longer counted as attempted.
- The tool-call limit is checked when a call is dispatched, for both backends. A Codex call over the limit is refused by the shared scheduler instead of on arrival.
- A plugin `observeToolResult` that throws is recorded as `plugin_hook_failed` and no longer fails the task (llama.cpp) or rejects the run (Codex).
- The bundled profile template uses `max_parallel_tasks` and `max_parallel_tool_calls`.
- Mattermost: the channel cursor is now `mattermost:<bot>:<channel>:last`, stored as JSON. A 3.1 `…:last_ms` cursor is read and upgraded in place, and is still written so that a rollback keeps working. An existing `…:reconcile_gap` record is moved into `channel_catchup_gaps` once.
- Mattermost: a live WebSocket post no longer moves the channel cursor past posts that are still missing.
- Mattermost: a request answered with `429` is repeated under a new `mattermost` retry policy (3 attempts, `Retry-After` up to 60 s). A burst of catch-up replies used to lose every reply past the server's rate limit.
- `GET /api/v1/artifacts/{id}` keeps its octet-stream response but streams it, verifying the digest as it goes. Team exports and extension evidence hash artifacts as streams instead of reading them whole.
- `/api/v1/tasks/{id}/artifacts` lists originals only; a task's renditions are listed with their original.

### Deprecated

- `execution.max_parallel_tools`. It limited tasks, not tools. It is still used when `max_parallel_tasks` is absent, and `runtimeProblems()` (`ardent config validate`, `ardent doctor`) then lists a `notice:` entry. `/health/ready` ignores notices.

### Removed

- The unused buffered `TeamArtifacts.fetchHermes` downloader, replaced by `ArtifactTransfers`.

## 3.1.4 - 2026-11-17

### Changed

- Update `@hono/node-server` to 2.1.6 and raise the minimum accepted version to `^2.1.6`, so installs no longer resolve the older 2.1.5.

## 3.1.3 - 2026-11-13

### Fixed

- Mattermost: a post longer than 16,000 characters is cut to that length. It used to be rejected on every reconciliation that still listed it, which stopped intake for the other channels and, after ten failed reconnects, ended the gateway.
- Mattermost: `@name:`, `@name;` and `(@name)` count as mentions, and a longer username such as `@name.helper` no longer does. A socket whose authentication is refused is closed.
- Telegram: a document that Telegram refuses to hand out (expired or unavailable) is passed on as metadata only. The failed lookup used to make every poll refetch the same update, so no later message was read.
- llama.cpp: a response stream that Ardent stops reading (for example after a malformed event) is cancelled, so the server does not keep generating into it.
- Artifacts: two tasks storing identical bytes in the same millisecond no longer collide on the temporary file.

## 3.1.2 - 2026-11-11

### Security

- Require patched Node.js 24.22.3 or 26.13.1 for supported runtime lines and update container and CI pins.
- Upgrade Hono to 4.13.18 to include the tiny-chunk request-body memory exhaustion fix (GHSA-39q9-qp46-w8xg).
- Remove unused package managers and their vulnerable bundled dependencies from the native-export image. The Node binary and application packages retain their existing paths.

## 3.1.1 - 2026-11-11

- Allow trusted extensions to declare bounded HTTP ingress capacity for chunked workflows. Management and independent ingress use separate buckets, and conflicting mounts fail before registration. Body limits, reserved routes and authentication remain enforced.

## 3.1.0 - 2026-11-11

- Add profile-specific asynchronous plugin factories, a supported plugin SDK, task-bound tool additions and restrictive tool filters, and drain/cleanup hooks that keep unresolved services and journals held.
- Preserve SQLite BLOB reads as Buffers for existing binary validators and retained upload receipts.
- Add validated wire extensions, retained workflow evidence and exports, owner-bound channel adapters and independently authenticated compatibility ingress. Deterministic extension execution journals attempts and holds unknown effects without replay.
- Separate background consumer startup from inspection, retain selected CLI environments and raw arguments, and protect offline discovery with exclusive ownership.
- Preserve historical inbound transport labels and external scheduler owner labels. Custom delivery descriptors require explicit handler validation; existing definitions and receipts are retained.

## 3.0.0 - 2026-11-10

### Changed

- Replace better-sqlite3 with pinned Node-API SQLite 3.54.1. Reject affected or unverifiable embedded versions independently of npm/image scanner coverage. Preserve profile files, transactional journals, rollback and backups.
- The low-level `TaskStore.db` type now exposes the application storage boundary; callers of driver-specific methods need to migrate. The management API, CLI and plugin hooks remain compatible.
- Check the real installed native engine, legacy-file preservation, read-only access, FTS5 transactions and atomic existing-file opens during acceptance.

## 2.3.1 - 2026-11-10

### Changed

- Use the released canvas Word codec 1.1.0 while preserving the established DOCX API.

### Fixed

- Make the A2A interoperability suite self-contained with independent transactional
  team reference peers, explicit Hermes compatibility and graceful fixture cleanup.
  Run all five scenarios in CI on both supported Node versions.

## 2.3.0 - 2026-11-08

### Added

- `document_render` with `format: "docx"` now writes a real DOCX artifact through
  `@hivemagnus/canvas-word-codec` instead of failing with `DOCX_UNAVAILABLE`. A new Markdown mapper
  (GFM via `marked`) turns headings, paragraphs, bold, italic, strikethrough, inline code, links,
  nested bulleted, numbered and task lists, block quotes, code blocks, tables and horizontal rules
  into the codec's Word exchange document. PNG and JPEG `data:` URI images are embedded; other images
  and ` ```svg ` figures become visible placeholders. Nothing is fetched or read from disk. A
  document beyond the exchange format's limits fails with `DOCX_RENDER_FAILED` and no effect; the
  artifact is still bounded by `artifacts.max_bytes`.

## 2.2.1 - 2026-11-08

### Fixed

- Context maintenance no longer imports the task context enum from `store.js`. Magnus adopts newer
  context maintenance onto an installed older runtime, whose `store.js` has no such export, so
  adoption failed to load in 2.2.0. A test now keeps the overlaid modules to base exports that every
  supported release provides.

## 2.2.0 - 2026-11-08

### Added

- `POST /api/v1/memory/credential/reload` (`reloadMemoryCredential`): re-reads only the
  `memory.token_env` variable from the profile environment file the gateway started from (`.env`
  or the protected `--env-file`), checks that it is a well-formed JWT, and swaps it into the
  gateway's shared environment so every later HiveMem request uses it without a restart. Answers
  `{reloaded, token_env, changed}`, `409` when memory is not `hivemem`, `422` when the credential
  is missing or malformed (the previous one stays in use). The token is never returned.
- Live reply streaming on `GET /api/v1/tasks/{id}/stream`. While a task runs, `task.text` and
  `task.delta` events carry the visible text of the current model step as the model writes it,
  for every task and backend. The text is not journaled and has no event id; reconnecting clients
  receive a `task.text` snapshot. Structured output is never streamed. `ardent chat` and the API
  share one filter for this.
- Team missions: `POST /api/v1/missions` accepts a `TeamMission` with an objective, up to 64 KiB
  of context items, labels and an idempotency key as a task in the new `mission` context. Tools
  follow the peer mission rule (`mission.resources`); memory reads use the private scope plus one
  `project:<id>` grant. The task result is a validated `TeamResult`. Sessions can be opened in
  the `mission` context (`POST /api/v1/sessions` `context`).
- Mission tools, each granted by a `tool:<name>` resource: `team_handoff`, `team_ask_user` (ends
  the turn as `input_required`), `team_propose_decision`, `artifact_write`, `document_render`
  (Markdown to PDF; DOCX reports that it is unavailable in this build) and `development_note`
  (also in direct tasks). Each records a journal event.
- Artifact manifests with revisions and supersession, `GET /api/v1/tasks/{id}/artifacts` and
  `GET /api/v1/artifacts/{sha256}/manifest`, a media-type allowlist, and the
  `artifacts.max_bytes` setting (default 2 MiB, at most 64 MiB).
- An append-only `development_records` table for the agent's development notes.
- `POST /api/v1/tasks/{id}/pause` and `/resume`: hold any queued or running task at its next step
  boundary, with `pause_requested`, `paused` and `resumed` journal events. Both are idempotent.
- Preview tasks: `POST /api/v1/preview/tasks` runs a prompt with unsaved soul, identity, skill
  selection or model overrides in the new `preview` context. Previews have read-only tools, never
  write memory, development records, identity or configuration, and their artifacts expire after
  24 hours.
- Development history: `GET /api/v1/development` merges development notes, operator notes
  (`POST /api/v1/development`), skill changes, identity edits and method reflections into one
  cursor-paginated record shape.
- CLI: `ardent mission submit`, `ardent preview`, `ardent development list`, and
  `ardent tasks pause` (`tasks resume` also releases a paused task).

### Fixed

- After `artifact_write` or `document_render` runs, large file content (text, base64 or Markdown
  over 8 KiB) is replaced in the model history and in `tool_attempt` journal events by a note with
  its size, digest and stored artifact reference. A multi-megabyte artifact no longer overflows the
  next model step's context or fills every task event stream and event page.

## 2.1.2 - 2026-11-07

The first release published from this repository.

### Repository

- Ardent now lives in its own repository, extracted from the Magnus monorepo
  (`packages/ardent` at commit `084a3292f4b459fe74c91af7e06b37d2aeb2774e`, the 2.1.1 release;
  see `provenance.json`). The package name, version, runtime code and published file set are
  unchanged; package metadata now points to this repository.
- Standalone build, lint, test, OpenAPI and package checks, a CI matrix on Node.js 24.22.1 and
  26.13.0, and a tag-triggered npm publication workflow with provenance through trusted
  publishing behind the protected `npm-publish` environment.
- The typed management client used by the tests is generated in this repository
  (`test/generated/ardent-openapi.ts`); Magnus generates its own from the published package.

### Maintenance

- Pin the installed `@a2a-js/sdk@1.3.0` (tag commit `29417a5`) in `protocol/lock.json`; the
  dependency moved from 1.2.1 without a lock update, so `npm run protocol:check` failed. The
  release adds database-backed stores only, and the interop results are the same on 1.2.1 and
  1.3.0. `npm run verify` now runs `protocol:check`.
- Mark the Python interop fixtures as detectable so CodeQL analyzes them.

## 2.1.1 and earlier

Released from the Magnus monorepo. See the
[Magnus changelog](https://github.com/HiveMagnus/Magnus/blob/main/CHANGELOG.md) for their notes.
