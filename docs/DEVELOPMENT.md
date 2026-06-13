# Development

## Prerequisites

- Node.js 20.10+ (see `.nvmrc`)
- pnpm 9+ (`corepack enable && corepack prepare pnpm@latest --activate`)
- On Linux: standard build tools for native modules (`build-essential`, `libssl-dev`)
- On Windows: Visual Studio Build Tools (windows-build-tools is deprecated; install via VS Installer)

## First run

```bash
pnpm install
pnpm build:packages           # compile internal packages once
pnpm dev                      # starts electron-vite dev (renderer + main + preload watch)
```

Drag any folder from `examples/` onto the running window to load it.

## Layout

- `apps/desktop/` — Electron app
  - `src/main/` — main process (Node)
  - `src/preload/` — context-bridge surface
  - `src/renderer/` — React app
  - `src/shared/` — types shared by main and renderer (NO runtime imports of node modules)
- `packages/bundle-schema/` — Zod schema + types for `manifest.json`
- `packages/api-client/` — HTTP client for CommerceOS (no Electron dependency)
- `packages/bundle-validator/` — CLI + library for validating bundles
- `examples/` — sample bundles for manual testing
- `docs/` — specs

## Build a distributable

```bash
pnpm build                    # compile everything (tsc + electron-vite)
pnpm release:dist             # produce installers for the current platform
```

To build for a specific OS:

```bash
pnpm --filter @heads-extractor/desktop run dist:mac
pnpm --filter @heads-extractor/desktop run dist:win
pnpm --filter @heads-extractor/desktop run dist:linux
```

Installers land in `apps/desktop/release/`.

## Release process

Releases are cut from `main` by pushing a SemVer tag:

```bash
git tag v0.1.0
git push origin v0.1.0
```

The `release.yml` GitHub Actions workflow then:

1. Builds the app for macOS (arm64 + x64), Windows (x64), and Linux (x64).
2. Uploads `.dmg`, `.zip`, `.exe`, `.AppImage`, and `.deb` artifacts.
3. Publishes a GitHub Release tagged with the version.

Code signing is **not** set up yet; builds are produced unsigned. To
enable, populate the secrets in `release.yml` (commented in-place) and
make sure your `CSC_LINK` / `CSC_KEY_PASSWORD` (macOS, Windows) and
`APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID` (macOS
notarization) values are set.

## Conventions

- Strict TypeScript everywhere (`strict`, `noUncheckedIndexedAccess`).
- ESM throughout (`type: module`, NodeNext-compatible imports include `.js` on relative paths so the compiled output works at runtime).
- The main process is the only place allowed to touch the filesystem, credentials, or the network.
- The renderer only talks to the main process through the `window.extractor` surface defined in `src/preload/index.ts`.
