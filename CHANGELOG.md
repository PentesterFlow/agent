# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/), and this project adheres to
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **Subscription logins (no API key)** — `/provider` has a new *Subscription* group.
  *Claude Code (subscription)* runs the official `claude` CLI as a stateless text
  backend, so a Claude Pro/Max login stays owned by the CLI (this app never
  handles the OAuth tokens). *Kimi Code (subscription)* signs in with the
  browser device-code flow, stores refreshable tokens in
  `~/.pentesterflow/auth/kimi-code.json` (0600) and talks to
  `api.kimi.com/coding/v1`.

### Changed

- **opencode "new designs" menu grammar everywhere** — the command menu, the
  `@` file menu, every interactive picker (`/provider`, `/model list`, agent
  choices) and the `/skills` toggle list now share one opencode-faithful look:
  borderless, full-width, flush-left; the selected row carried by an
  edge-to-edge highlight with a `┃` focus bar; a `▪` marker on the durable
  current value (e.g. the active model/provider — the `· current` label
  convention maps to it automatically); faint category headings; and a single
  faint `…` overflow row instead of a counted "N more" label. Permission,
  secret-input and the first-run onboarding dialogs stay centered.
- **opencode-style command menu** — the `/` command and `@` file menus are now
  borderless, full-width lists flush to the left edge and anchored directly
  above the composer (no bordered card, header, or caret), exactly like
  opencode's command menu. The selected row is carried by a subtle full-width
  highlight bar with its description brightened; descriptions stay column-
  aligned. The first-run setup picker keeps its bordered card (new `inline` flag
  on the shared `MenuFrame`/`MenuRow`).
- **opencode-style TUI chrome** — the status bar now leads with a filled
  posture **mode chip** (`ASK` / `AUTO` / `YOLO`, colored by how much the agent
  may do unattended) followed by a persistent `model · target · ★findings`
  segment line; the bordered composer tints its frame to the active posture
  (amber under YOLO); and multi-line user prompts now carry a left `│` rail so a
  prompt reads as one block, matching the existing tool/finding/error rails.
  Single-column layout and the quiet-by-default status philosophy are kept.

### Added

- **Interactive, filterable `/model` picker** — the model menu (and any picker
  with more than a handful of options) is now live-searchable like opencode:
  type to fuzzy-filter the list, with the query shown in the title row (`▌`
  cursor), `↑↓` to move, Enter to select, and Esc to clear the filter before it
  cancels. Short lists stay non-searchable and keep the 1-9 quick-jump. Opt in
  or out explicitly with `Question.searchable`.
- **`/cockpit` — security situational board** — an OpenCode-style overlay that
  snapshots the engagement at a glance: current target & scope, confirmed
  findings by severity, tested-surface coverage, and a short ranked list of
  agentic next moves (set a target, triage & `/report`, run recon, cover
  untested vuln classes, pin an unrestricted scope, review WAF-blocked probes).
  The layout and heuristics are a pure, unit-tested core (`src/ui/cockpit.ts`);
  the overlay (`src/ui-opentui/Cockpit.tsx`) is a thin renderer. Esc/q closes.
- **Fourteen more OpenAI-compatible providers** — `huggingface` (Inference
  Providers router), `siliconflow`, `nebius`, `novita`, `lambda`, `chutes`,
  `zai` (Zhipu GLM), `sambanova`, `meta` (Llama API), `stepfun`, `gmi`
  (GMI Cloud), `nanogpt`, `inception` (Mercury dLLMs), and `vercel` (AI Gateway)
  join the provider catalog, selectable via `/provider` → "More providers…".
  Each is a Bearer-auth preset with a base URL verified against the provider's
  current docs and a curated model list (live `/models` still wins); keys read
  from their standard env vars (`HF_TOKEN`, `SILICONFLOW_API_KEY`,
  `NEBIUS_API_KEY`, `NOVITA_API_KEY`, `LAMBDA_API_KEY`, `CHUTES_API_KEY`,
  `ZAI_API_KEY`, `SAMBANOVA_API_KEY`, `LLAMA_API_KEY`, `STEP_API_KEY`,
  `GMI_API_KEY`, `NANOGPT_API_KEY`, `INCEPTION_API_KEY`, `AI_GATEWAY_API_KEY`).
- **OpenTUI-only terminal UI** — full-width chat, app-owned scroll,
  click-to-expand tool output and subagent progress, calm status chrome.
  Ink path and left sidebar removed.
- **Permission tiers** — `/mode ask|auto-safe|yolo` plus plan/act work mode;
  auto-safe auto-approves observational tools only.
- **Delegates & skill forks** — `delegate_task` (worker/explore) and
  `load_skill fork=true` for compressed child-agent runs; expandable `↳`
  progress lines.
- **Background shell jobs** — `shell(background=true)`, `background_status`,
  `/jobs`, completion notices.
- **Context hygiene** — microcompact before LLM compact, pinned session memory,
  off-transcript storage for huge tool results, quiet skill router.
- **Auto-continue** — per-turn tool budget quietly continues (no Max Steps modal).
- **Clipboard** — robust paste (bracketed + Cmd/Ctrl+V host clipboard) and copy
  (OSC 52 + host clipboard fallback).
- **Saved memory (`#` quick-add)** — curated facts under `.pentesterflow/memory/`;
  catalog pinned into the system prompt; manage with `/memory`.
- **Parallel tool dispatch** — independent tool calls in one step run
  concurrently (bounded); permission prompts stay serialized.
- **LLM retry/backoff** — 429/5xx and connection drops with exponential backoff
  and `Retry-After` support (OpenAI-compatible clients).

### Changed

- **Self-update hardening** — versioned updates pin the installer to the release
  tag (immutable) on `raw.githubusercontent.com`.
- **Release metadata** — synchronized npm dependency metadata with the Bun
  package graph and documented Bun as the supported development package
  manager.
- **Production copy** — quieter empty state, status phases, expand cues, and
  first-run setup labels.

### Fixed

- **Redaction gaps** — connection-string query-param credentials, HTTP Digest
  `response=` hashes, and GCP service-account `private_key_id` are masked.
- Closed out the internal code audit: 35 of 39 findings fixed, 3 accepted as
  intentional, 1 hardened (see `AUDIT.md`).
- **Copy/paste** under OpenTUI alternate screen (renderer OSC 52 + system
  clipboard fallback).

## [0.2.0] - 2026-06-06

Hardening, model tuning, and a transcript/status overhaul, plus Claude
Code-style permission bypass. Focus areas: the permission model, Kimi K2.6/K2.5
behavior, and making long-running turns legible.

### Added

- **`--yolo` flag** — canonical short flag for permission-bypass mode;
  `--dangerously-skip-permissions` is kept as an alias.
- **SuperMode badge** — when permission-bypass is on, a right-aligned
  `SuperMode` indicator is pinned to the status bar in every phase so it's
  always clear that approvals are being skipped.
- **`temperature` config option** — sent to providers that accept it;
  automatically omitted for models that reject it (Kimi K2.6/K2.5 lock it to 1).
- **`max_tokens` config option** — per-response token cap. Kimi defaults to
  2048 (these models can't be slowed via temperature) so a turn can't narrate
  unbounded; override per config.
- **Kimi thinking toggle** — `thinking: disabled` is now sent for the reasoning
  models that support it (K2.6/K2.5) to suppress the `reasoning_content` trace.
- **Markdown tables and links** in the transcript — pipe tables render as an
  aligned grid; `[label](url)` renders as styled `label (url)`.
- **Structured HTTP responses** — `http` tool results color the status line by
  class (2xx/3xx/4xx/5xx), dim header names, and syntax-highlight JSON bodies.
- **First-class findings** — `confirm_finding` now renders a severity-colored
  finding card instead of a generic tool line, and the `findings` filter keys
  off it.
- **Live turn feedback** — the busy status line names the in-flight tool and
  shows an elapsed `m:ss` clock, so a slow tool is distinguishable from a hang.
- **`NO_COLOR` support** — when `NO_COLOR` is set, the UI's chalk instances drop
  to level 0 and color is not force-enabled (per no-color.org).

### Changed

- **Permission bypass now skips *everything*** — YOLO / `--yolo` /
  `--dangerously-skip-permissions` auto-approves all prompts, including the
  sensitive-file and SSRF/private-host gates (the `bypassYolo` carve-out was
  removed), matching Claude Code's `--dangerously-skip-permissions`. The shell
  denylist still hard-blocks catastrophic commands. **Breaking** for anyone who
  relied on YOLO still prompting for credential paths.
- **Session-scoped approvals** — an "allow session" decision is now keyed to the
  specific command, request origin, or target path instead of the bare tool
  name, so approving one `shell`/`http`/`file_write` call no longer whitelists
  every later call of that tool for the session.
- **Kimi auto-compaction sized to context window** — K2.6/K2.5 (256K) compact at
  ~196K rather than the generic 16K default, so their large window is actually
  used; small Moonshot models are tightened to avoid silent overflow.
- **Permission modal shows the full command** — shell/http/file requests display
  the exact, untruncated, code-styled payload being approved.

### Fixed

- **"Stuck on planning"** — streaming responses now advance the status phase to
  "answering" on the first delta instead of showing "planning" for the entire
  generation.
- **Silent reasoning-model stalls** — `reasoning_content` deltas are streamed as
  visible progress (and kept out of conversation history) so a reasoning model
  no longer looks frozen while thinking.
- **Kimi `temperature` 400s** — `temperature` is no longer sent to K2.6/K2.5,
  which reject any value other than 1.

### Security

- **SSRF guard on the `http` tool** — requests whose host is (or resolves to) a
  private, loopback, link-local, or cloud-metadata address require an explicit,
  non-cached approval (shared with `web_fetch`); covers IPv4, IPv6, and
  `::ffff:` mapped forms.
- **Fail-closed self-update** — the installers (`install.sh`, `install.ps1`)
  now refuse to install a binary they can't SHA-256 verify (missing
  `SHA256SUMS`, missing checksum tool, or mismatch are all fatal). Override with
  `PENTESTERFLOW_SKIP_CHECKSUM=1`.

## [0.1.0] - 2026-05-31

First public release of pentesterflow — an agentic offensive-security CLI for
security engineers, professional penetration testers, and bug hunters.

### Added

- **Baseline x64 release binaries** — x64 standalone binaries are now built
  with Bun's baseline runtime so older x86_64 CPUs without AVX2 do not crash
  with `Illegal instruction` on startup.
- **Continuous learning intelligence** — local project and personal knowledge
  bases store redacted lessons from completed turns and compactions, including
  user preferences, decisions, proven workflows, mistakes, tool/config patterns,
  coverage gaps, finding patterns, and recon lessons. Relevant memories are
  retrieved silently as hidden context so future sessions improve without
  manual memory management.
- **Resume recap** — `--resume <session-id>` now opens with a concise recap of
  the previous session's persistent memory, similar to Codex-style session
  continuity, so analysts can immediately see what happened before continuing.
- **LM Studio stop-token handling** — OpenAI-compatible LM Studio responses now
  send chat-template stop tokens and trim leaked markers such as `<|user|>` and
  `<|observation|>` in both streaming and non-streaming paths.
- **Cleaner shell transcript states** — search commands with no matches now show
  `[no match]` instead of a misleading success line, and non-zero no-output
  shell results render as `(no output)`.
- **Kimi provider support** — first-class `kimi` backend, default Moonshot API
  settings, provider-scoped model listing, secret API-key prompt in the
  provider picker, and Kimi-compatible request shaping.
- **Groq provider support** — first-class `groq` backend, default Groq
  OpenAI-compatible endpoint, `GROQ_API_KEY` loading, model listing, and
  secret API-key prompt in the provider picker. Groq sessions use a compact
  system prompt and lower auto-compaction threshold to avoid on-demand TPM 413
  errors during long assessments.
- **Gemini provider support** — first-class `gemini` backend, native
  `generateContent` tool-call integration, `GEMINI_API_KEY` loading,
  interactive API-key setup, recommended PentesterFlow-fit model ordering, and
  `cheap cost` tags for low-cost Gemini models in the picker.
- **Burp bridge runtime** — `pentesterflow --burp [port]`, `/burp [port]`, Burp
  task ingestion, issue import endpoints, and Browser Capture tools for reading
  queued Burp requests and confirmed issues from the CLI session.
- **Context snapshots and session memory** — compacted engagement memory,
  `/compact`, `/memory`, `/snapshot`, automatic five-minute context snapshots,
  persisted memory in session files, and status-bar memory counters.
- **Coverage-driven next steps** — `/next [objective]` uses coverage state to
  propose concrete untested endpoint / parameter / vulnerability-class checks
  without running tools.
- **Improved terminal UX** — full-width dynamic banner layout, framed input
  prompt lines, better multi-line history behavior, and clearer context usage
  display.
- **LLM backends** — Ollama and OpenAI-compatible clients (LM Studio, vLLM,
  llama.cpp server, remote providers) with NDJSON / SSE streaming, abort-aware
  fetch, a `ready` / `disconnected` health probe, and error classification.
- **Eleven built-in tools** — `shell` / `BashTool`, `file_read` / `file_write` /
  `file_edit` (with PascalCase aliases), `GlobTool`, `GrepTool`, `http`,
  `web_fetch`, `web_search`, `ask_user`, `confirm_finding`, `coverage`,
  `load_skill`, and the `browser_capture_*` family.
- **Ten skills** — `recon`, `webvuln`, `ssrf`, `ssti`, `jwt`, `graphql`, `race`,
  `takeover`, `supabase`, and `deserialize`, loaded on demand from markdown
  playbooks. Scaffold new ones with `/skills new`.
- **Scope-locked system prompt** — penetration testing / bug bounty / code
  review / coding only, calibrated against OWASP Top 10, the Bugcrowd VRT, and
  PortSwigger research (markers pinned in tests).
- **Agent loop** — autonomous plan → act → observe → verify → report with
  `AbortSignal` cancellation, error recovery, `@file` mention expansion, and
  session save on every history mutation.
- **MCP integration** via `@modelcontextprotocol/sdk`, including one-flag Browser
  MCP and a standalone `pentesterflow-browser-mcp` stdio server with a local
  capture-ingest endpoint.
- **Findings workflow** — verified bugs written to `./findings/<slug>.md` with a
  copy-pasteable PoC, impact, and remediation.
- **Safety rails** — shell denylist, sensitive-path gating, and credential
  redaction on `/compact` and `/export`.
- **Terminal UI** — banner, scrollback transcript, multi-line input with
  bracketed-paste, slash-command completion menu, `@file` mention picker,
  markdown rendering, status bar, and permission / question modals.
- **Configuration** — zod-validated `~/.pentesterflow/config.json` with
  crash-safe atomic saves; resumable sessions; structured JSON-lines logs.
- **Quality** — 300+ unit and integration tests (vitest), typecheck, and lint
  gated by `npm run ci`.
- **Distribution** — tsup ESM bundle, single-file binaries, and GitHub Actions
  for CI (Node 20 + 22 on Ubuntu + macOS) and tagged releases (npm +
  cross-platform binaries).

### Changed

- **CLI bridge naming** — `--browser-ingest` is now a deprecated alias for
  `--burp`, keeping old commands working while making Burp integration clearer.
- **Kimi tool-call compatibility** — Kimi OpenAI-compatible requests disable
  provider-side thinking to avoid tool-call failures caused by missing
  `reasoning_content`.
