# heads-extractor

Desktop tool for extracting data from a running [CommerceOS](https://dev.heads.com) instance. Non-technical users drag-and-drop pre-built **bundles** that describe which endpoints to fetch, how to transform the response (via [mapped types](https://github.com/ByHeads/commerceos-api-reference/blob/main/reference/mapped-types.md)), and what to write to disk (CSV, Excel).

> Status: pre-alpha. v1 is fetch-only; uploads come later.

## What's inside

```
heads-extractor/
├── apps/
│   └── desktop/             # Electron + React + Vite app
├── packages/
│   ├── bundle-schema/       # Manifest schema + runtime types (Zod)
│   ├── bundle-validator/    # CLI for validating .heads-bundle files
│   └── api-client/          # Thin CommerceOS HTTP client
├── examples/
│   └── z-reports/           # Sample bundle for development
├── docs/
│   ├── BUNDLE-SPEC.md       # Bundle format reference
│   └── DEVELOPMENT.md       # Local dev guide
└── .github/workflows/       # CI + cross-platform release builds
```

## Quick start

```bash
# 1. Install
pnpm install

# 2. Build internal packages
pnpm build:packages

# 3. Run the desktop app in dev mode
pnpm dev
```

To validate a bundle from the command line:

```bash
pnpm validate-bundle ./examples/z-reports
# or against a packaged file:
pnpm validate-bundle ./path/to/something.heads-bundle
```

## Bundles

A bundle is a `.heads-bundle` file (a zip archive) that contains:

- `manifest.json` — base URL, endpoint definitions, parameter declarations, output formats
- `mapped-types/*.json` — mapped types to install or reference
- `assets/` — optional, for icons or templates

See [`docs/BUNDLE-SPEC.md`](docs/BUNDLE-SPEC.md) for the full spec.

## Authentication

Credentials are entered per-tenant inside the app. Two modes are supported:

- **OAuth 2.0 client credentials** (`client_id` + `client_secret`)
- **API key** (`X-Api-Key` header)

Credentials are stored using Electron's `safeStorage` (OS-level encryption via Keychain/DPAPI/libsecret).

## Releases

Tag-triggered. Push a tag matching `v*` and GitHub Actions builds signed installers for macOS (DMG), Windows (NSIS), and Linux (AppImage, deb).

```bash
# Cut a release
git tag v0.1.0
git push origin v0.1.0
```

See [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) for more.

## License

MIT — see [`LICENSE`](LICENSE).
