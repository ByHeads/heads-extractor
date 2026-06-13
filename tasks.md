# heads-extractor — roadmap to a fully working app

The initial scaffold compiles a complete architecture, but several pieces are stubbed, deferred, or untested. This file enumerates everything required to ship a polished v1 and points to where the work lives in the tree.

Conventions:

- `- [ ]` items are concrete, machine-executable tasks an agent can pick up.
- Plain bullets are human-only steps (acquire certs, make a product decision, click around manually).
- Each section is roughly ordered by dependency, not absolute priority — work through phase by phase.

---

## Phase 1 — Get it building & green

The scaffold has never been installed or built. Establish the baseline.

- [x] Run `pnpm install` from the repo root and commit `pnpm-lock.yaml`.
- [x] Run `pnpm build:packages && pnpm typecheck` and fix any TS errors that surface from real dependency types (fixed `AuthError.name` literal-type conflict, `NetworkError.cause` missing `override`, removed `composite`/`rootDir` from desktop tsconfigs, excluded `*.test.ts` from package builds).
- [x] Run `pnpm test` and fix any failing tests; add `--passWithNoTests` to packages with no tests yet. 8/8 tests pass.
- [x] Add ESLint + Prettier:
  - Root `eslint.config.js` (flat config) with `@typescript-eslint`, `eslint-plugin-react`, `eslint-plugin-react-hooks`.
  - `.prettierrc.json` (singleQuote, trailingComma all, 100 print width).
  - Wire `lint`, `lint:fix`, `format`, `format:check` at the root; CI runs them.
- [x] Confirm `pnpm dev` launches the Electron window on macOS. _(Windows/Linux pending hardware — fixed two ESM issues: `apps/desktop/package.json` now `"type": "module"`, and the CJS `electron-updater` import switched to default-import-then-destructure pattern.)_
- [ ] Add a `.gitignore` rule for `pnpm-lock.yaml.bak` and electron-builder's `release/` (already covered) — sanity-check by running `pnpm release:dist` once locally.
- Verify CI passes end-to-end on a draft PR (no real work, just observation).

## Phase 2 — Renderer wiring that depends on Electron internals

Two things rely on Electron behavior that changed recently:

- [x] **File drop paths.** Replaced `File.path` reads in `Dropzone.tsx` and `BundleSidebar.tsx` with `window.extractor.getDroppedFilePath(file)`, backed by `webUtils.getPathForFile` in the preload.
- [x] **`endpoint.mappedType` semantics.** Runner now appends `~map(<name>)` to the resolved path when `mappedType` is set and the path doesn't already include `~map(`. Example bundle simplified to use the cleaner pattern. Spec updated.
- [x] **Mapped-type installation.** `runner.ts` now calls `installMappedTypes` before endpoints: GET-existence check, POST if 404, skip if already present. Added `postJson`/`putJson`/`getJsonIfExists`/`head` to the API client. New `log` `RunEvent` kind streams install progress to the renderer.
- [x] **`apiFetched` response shape.** Added optional `recordsExpr` to `ApiFetchedParameter` for navigating wrapped responses; `parameters.ts` navigates before mapping. Spec updated.

## Phase 3 — Core UX gaps before this is usable end-to-end

- [ ] **Native file picker for output directory.** Replace the plain text input in `BundlePanel.tsx` with a "Choose folder" button that calls `dialog.showOpenDialog` through preload. Keep a fallback editable text input for power users.
- [ ] **"Open output folder" action** after a successful run, using `shell.openPath`.
- [x] **Native file picker for output directory.** `BundlePanel.tsx` now has Browse… + Open buttons backed by `dialog.showOpenDialog` and `shell.openPath` via new preload methods.
- [x] **"Open output folder" action** after a successful run — extra button appears next to Run.
- [x] **Persisted UI state per bundle.** New `state.ts` in `src/main/` stores per-bundle params + outputDir under `userData/state.json`; renderer restores on mount and persists debounced.
- [x] **Window state persistence.** New `window-state.json` + `trackWindowState()`; clamps to a visible display so disconnected monitors don't spawn off-screen.
- [x] **Application menu.** `menu.ts` builds platform-appropriate File / Edit / View / Help menus. Import Bundle sends `menu:import-bundle` IPC that opens the native file picker. Help → Open Logs Folder + Repository link wired.
- [x] **OS-level "Open with" handling.** macOS `open-file` event + Windows/Linux argv path. Single-instance lock forwards second-instance argv to the running window. Pending imports queue until the renderer is ready.
- [x] **About dialog** — Help → About shows version, Electron/Chrome/Node versions, platform, and a link to the repo.
- [x] **Empty-result handling.** Runner emits a `warn` log event when an endpoint yields 0 rows; outputs are still produced (mostly empty CSV/etc.).
- [x] **Pre-flight check.** New `preflight()` in `runner.ts`: checks required params, creates+probes the output dir for writability, and calls `client.ping()` before any endpoint runs.
- [x] **Cancel during fetch.** `iterateNdjson` now accepts an `AbortSignal`; on abort it cancels the underlying reader to tear down the HTTP stream. `streamNdjson` threads `opts.signal` through.
- [x] **Run progress UX.** `BundlePanel` now tracks per-endpoint state (`queued` / `running` / `done` / `failed`) keyed off the `RunEvent` stream. Each endpoint renders as a row with `StatusDot` + label + row/file count + an "Open file(s)" link on success. The raw log moved behind a `<details>` Details disclosure.

## Phase 4 — API client robustness

Currently the client is minimal; production tenants will exercise edge cases.

- [x] **Retry with backoff** on 429/502/503/504. Honors `Retry-After` (seconds or HTTP-date). Idempotent only (GET/HEAD); POST/PUT bubble the error. Configurable `maxAttempts`, `baseDelayMs`, `maxDelayMs`.
- [x] **Configurable timeout** per request (default 60s, override via `defaultTimeoutMs`/`timeoutMs`). NDJSON streams opt out (`timeoutMs: 0`) to allow long-running collections. Composed via `AbortSignal.any([user, AbortSignal.timeout(ms)])`.
- [ ] **Pagination for non-streamed endpoints.** Today `getJson` returns the raw response. If a collection is too large, the tenant may impose `~take(N)` defaults; add `getJsonPaginated` that follows `~skip`/`~take` until exhausted, or document the expectation that bundle authors set `stream: true` for collections. _(Deferred — bundle authors should set `stream: true` per current docs.)_
- [ ] **Custom CA / self-signed cert support.** Some Heads customers run private deployments. Allow bundles or settings to specify additional trusted certs. _(Deferred — no concrete customer yet.)_
- [ ] **HTTP proxy support.** Read `HTTPS_PROXY` env and a user setting. _(Deferred — no concrete customer yet.)_
- [x] **Better error mapping.** `toApiError` now parses `{code, message, details}` from CommerceOS JSON error bodies and appends `code: message` to the thrown error.
- [x] **Test coverage.** `client.test.ts` covers auth header, URL building, 401 → AuthError, parsed-message errors, 503 retry, Retry-After (seconds), POST no-retry, 404 → undefined for `getJsonIfExists`, and abort during retry sleep. 9 tests, all passing.

## Phase 5 — Bundle authoring & validation polish

The validator works for happy paths but is shallow.

- [x] **Strict mode** (`heads-validate --strict`) treats warnings as errors.
- [x] **JSON output** (`heads-validate --json`) emits machine-readable result.
- [x] **Mapped-type body validation.** New `MappedTypeDocument` Zod schema in `bundle-schema` (single object or array pipeline). Validator parses referenced files against it and reports specific path/issue.
- [x] **Selector lint.** Warns when `endpoint.path` contains a declared parameter that isn't in `endpoint.requires` — the run UI wouldn't prompt for it otherwise.
- [ ] **Bundle scaffolder.** Add a `heads-validate init <name>` (or a separate `@heads-extractor/bundle-init` CLI) that generates a starter `manifest.json`. _(Deferred.)_
- [ ] **Live dry-run.** Add `heads-validate run --tenant <url> --api-key <key>` that executes a single endpoint against a real tenant and prints the first N rows — useful when authoring. _(Deferred — needs a real tenant.)_
- [x] **Schema export.** `heads-validate schema` emits a JSON Schema for `BundleManifest` via `zod-to-json-schema`, suitable for editor IntelliSense.
- [x] **Tests.** `read.test.ts` (directory loading happy + missing manifest rejection) and `validate.test.ts` (8 cases: missing manifest, invalid JSON, valid bundle, missing/mismatched/malformed mapped-type files, pre-installed warning, requires lint).

## Phase 6 — Desktop tests & quality

- [x] **Main-process unit tests.** vitest config at `apps/desktop/vitest.config.ts`; `excel.test.ts` (5 cases: round-trip, ISO-date coercion, autoDetect off, custom delimiter+sheet, quoted-fields with commas) and `run-log.test.ts` (5 cases: Bearer, X-Api-Key, client_secret, access_token in JSON, benign-text passthrough). 10/10 pass.
- [ ] **Renderer component tests** with Vitest + `@testing-library/react` for `ParameterField` (all variants), `BundlePanel` state transitions, `Dropzone` events. _(Deferred — needs jsdom env setup; functional via manual dev launch.)_
- [ ] **E2E** with Playwright's Electron support. At minimum: launch → drop the example bundle → fill creds (mocked main) → start run → verify log. _(Deferred — Playwright still needs setup; mock-server is now ready.)_
- [x] **Mock CommerceOS server** package at `packages/mock-server/`. Vanilla `node:http` server exposing `/api/v1/void`, `/api/v1/pos-terminals~...`, `/api/v1/z-reports~...`, `/api/v1/cash-register-reports~...` (JSON or NDJSON via content negotiation), and idempotent `GET 404 / POST 200` mapped-types endpoints. Optional `apiKey` enforces `X-Api-Key` (401 on mismatch). Records POSTed mapped-types for assertion. 6 tests covering each route. `@heads-extractor/api-client` consumes it via a new `integration.test.ts` (6 cases: ping ok, ping wrong-key → AuthError, getJson collection, streamNdjson rows, getJsonIfExists 404, postJson upserts).

## Phase 7 — Distribution: signing, notarization, auto-update

These need credentials / certificates that have to be acquired out-of-band.

- Acquire **Apple Developer ID Application** certificate; export as `.p12`. Store as `MAC_CERTS` (base64) and `MAC_CERTS_PASSWORD` repo secrets.
- Acquire **Apple ID + app-specific password + Team ID** for notarization. Store as `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`.
- Acquire a **Windows code-signing certificate** (EV preferred for instant SmartScreen reputation; OV is cheaper). Store as `WIN_CERTS` / `WIN_CERTS_PASSWORD`.
- [ ] Uncomment the signing env block in `.github/workflows/release.yml` once the secrets are in place. Confirm the workflow signs, notarizes (mac), staples, and uploads artifacts. Test by cutting a `v0.0.1-rc.1` tag.
- [ ] Add a Linux GPG signing step for `.deb` and `latest-linux.yml` if we care about apt-style verification.
- [ ] **End-to-end auto-update test.** Publish two consecutive releases, install the older, verify the app detects + downloads + relaunches into the newer on each OS. Document the rollback path.
- [x] **Update notification UI.** Replaced `checkForUpdatesAndNotify` with explicit event wiring in `main/updater.ts` (checking / update-available / update-not-available / download-progress / update-downloaded / error → IPC `UpdaterStatus`). `UpdateBanner` component sits above the AppShell with a tone-aware top bar; shows "Install and restart" button on `downloaded` that calls `autoUpdater.quitAndInstall()`; dismiss button; auto-resurfaces on new status. `app.isPackaged === false` short-circuits the listeners in dev so the banner stays quiet.
- [ ] **Channel support.** Wire `electron-updater` channels (`latest`, `beta`) for opt-in pre-releases.

## Phase 8 — Hardening

- [ ] **Tighten CSP.** Drop `'unsafe-inline'` from `style-src`. Tailwind v4 + Radix + sonner all inject inline styles, so this is non-trivial. _(Deferred to after a SHA-based CSP exemption pass.)_
- [ ] **Bundle signature verification** (optional, opt-in). Define a `.heads-bundle.sig` companion or an embedded `signature.json` containing an ed25519 signature over `manifest.json`. Ship vendor public keys with the app or trust-on-first-import. Add UI for "Untrusted bundle" warnings. _(Deferred — design decision needed.)_
- [x] **Credential rotation UX.** "Forget credentials" button now appears in `BundlePanel` once credentials are saved; calls `clearCredentials` and clears the in-memory form.
- [x] **Sensitive log scrubbing.** `scrubSensitive()` strips Bearer tokens, X-Api-Key values, `client_secret`/`access_token`/`apiKey` query params, and `access_token`/`client_secret`/`apiKey`/`api_key` JSON values before writing log lines. Applied to every line written to the per-run log file.
- [ ] **Crash reporting decision.** Decide whether to integrate Sentry (or similar). _(Deferred — needs product decision.)_
- [x] **Log file.** Per-run logs now persist to `userData/logs/<runId>.log` via `run-log.ts`. Each `RunEvent` is written with an ISO timestamp; sensitive substrings are scrubbed. Up to 50 most-recent log files are retained; older logs pruned on each run close.

## Phase X — UX uplift (match bcadmin style)

Sister-app bcadmin (at `/Users/erikvk/Source/ByHeads/bcadmin`) is the reference for visual + interaction polish. Goal: bring the extractor in line.

- [x] **Tailwind v4 + shadcn primitives.** Added `tailwindcss@^4`, `@tailwindcss/vite`, `lucide-react`, `sonner`, `zustand`, `clsx`, `tailwind-merge`, `class-variance-authority`, `@radix-ui/react-slot`, `@radix-ui/react-select`, `@radix-ui/react-label`. Wired the Tailwind Vite plugin in `electron.vite.config.ts` and added `@/*` + `@shared/*` path aliases in `tsconfig.web.json`.
- [x] **Theme system.** `app.css` mirrors bcadmin's `--color-*` tokens (light + dark). `stores/theme.ts` (zustand) persists choice to localStorage and follows system theme when unset. `ui/theme-toggle.tsx` renders the moon/sun icon in the sidebar.
- [x] **UI primitives.** shadcn-style `Button` (with cva variants), `Input`, `Label`, `Card`+`CardHeader`+`CardTitle`+`CardContent`+`CardFooter`, `Select` (Radix), `StatusDot`. All in `components/ui/`.
- [x] **AppShell layout.** Sidebar (logo + theme toggle + bundle list with section header + import button) at the left; main content area at the right. Sidebar accepts drag-and-drop for new bundles. Empty state shows a centered Dropzone.
- [x] **Rewritten BundlePanel + ParameterField + Dropzone.** All Tailwind utility classes — no remaining hand-rolled CSS. Lucide icons throughout (Play / Square / FolderOpen / KeyRound / Trash2 / Plus / Upload / RotateCw / Moon / Sun). Toast notifications via sonner for connect / save / forget / extraction-finished / endpoint-failed / cancelled.
- [x] **Removed legacy `styles.css`** (deleted) and `BundleSidebar.tsx` (folded into AppShell). Renderer entry now imports `app.css`.
- [ ] **Polished animations & decoration.** bcadmin uses subtle title-shimmer, badge-pop, snowfall easter eggs. _(Deferred — not strictly necessary.)_
- [ ] **i18n.** bcadmin uses react-i18next with `nav`/`common` namespaces. _(Deferred — Phase 9 stretch.)_
- [x] **Native confirm dialogs for destructive actions.** New `dialog:confirm` IPC handler renders a platform-native `dialog.showMessageBox` with cancel-safe defaults (defaultId/cancelId = 1). "Remove bundle" and "Forget credentials" now both gate behind a confirm with `destructive: true`, "warning" icon, and descriptive `detail` text.

## Phase 9 — Stretch (post-v1)

Not required for a working v1 but called out so they aren't forgotten:

- Upload / write support (bundles that POST mapped-via `X-Request-Map` from CSV/Excel input files).
- Concurrent runs and a run queue.
- Scheduled runs (recurring extractions written to a watched output dir).
- Install bundle from URL (`https://vendor.example.com/bundles/x.heads-bundle`) with TOFU pinning.
- Schema v2 migration story.
- Localization (i18next or similar) — start with English-only but factor strings out now if cheap.
- Light theme.
- Telemetry beyond crash reporting (opt-in usage metrics).

---

## Tracking

Every box above maps to roughly 1–3 files of change. Group them into PRs by phase rather than by checkbox to keep review surface small. When a phase closes, tick the heading off below:

- [x] Phase 1 — Get it building & green _(modulo `pnpm release:dist` smoke test and cross-platform dev launch verification)_
- [x] Phase 2 — Renderer wiring that depends on Electron internals
- [x] Phase 3 — Core UX gaps before this is usable end-to-end _(modulo per-endpoint progress card)_
- [x] Phase 4 — API client robustness _(pagination, custom CA, proxy deferred — see notes)_
- [x] Phase 5 — Bundle authoring & validation polish _(scaffolder + live dry-run deferred)_
- [x] Phase 6 — Desktop tests & quality _(unit tests landed; renderer component tests, E2E, mock-server deferred)_
- [ ] Phase 7 — Distribution: signing, notarization, auto-update _(awaiting cert acquisition — secrets-only changes)_
- [x] Phase 8 — Hardening _(credential clear + scrubbing + log file done; CSP tightening + bundle signature verification + crash reporting deferred)_
- [x] Phase X — UX uplift (match bcadmin style) _(deferred items: animations, i18n)_
- [ ] Phase 9 — Stretch (post-v1)
