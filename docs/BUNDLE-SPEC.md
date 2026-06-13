# Bundle Specification

A **bundle** is a self-contained, run-only configuration that tells Heads
Extractor _what_ to fetch from a CommerceOS tenant, _how_ to transform the
response, and _where_ to write the result. Bundles are tenant-specific:
they include a base URL and (optionally) ship mapped types that the
extractor can install on the tenant.

## File format

A bundle is distributed as a single file with the extension
**`.heads-bundle`** — a regular `zip` archive containing at least
`manifest.json` at the root. Folder layout inside the archive:

```
manifest.json                  # required
mapped-types/                  # optional; one JSON file per mapped type
  com.example.z-report-row.json
  ...
assets/                        # optional; icons, README, sample data
  icon.png
README.md                      # optional, human-readable
```

In dev, an unzipped folder can also be loaded (the validator and the
desktop app both accept a directory path).

## `manifest.json`

The manifest is the single source of truth for a bundle. Field reference:

| Field           | Type                              | Required | Notes                               |
| --------------- | --------------------------------- | -------- | ----------------------------------- |
| `schemaVersion` | `1`                               | yes      | Pinned to the current schema major. |
| `id`            | string (`com.vendor.name` style)  | yes      | Globally identifies the bundle.     |
| `name`          | string                            | yes      | User-facing display name.           |
| `version`       | SemVer string                     | yes      | `0.1.0`, `1.2.0-beta.1`, etc.       |
| `description`   | string                            | no       | Shown in the bundle list.           |
| `vendor`        | object `{ name, url?, contact? }` | no       | Who built the bundle.               |
| `tenant`        | object — see below                | no       | Optional default tenant URL hint.   |
| `auth`          | object — see below                | yes      | Allowed auth methods.               |
| `parameters`    | array of `Parameter`              | no       | What the user must enter to run.    |
| `mappedTypes`   | array of `MappedTypeRef`          | no       | Mapped types shipped or referenced. |
| `endpoints`     | array of `Endpoint`               | yes      | At least one endpoint to fetch.     |
| `workbooks`     | array of `Workbook`               | no       | Multi-sheet XLSX files (see below). |

### `tenant`

The whole `tenant` field is **optional**. Each install enters its own
CommerceOS URL in the bundle's Tenant card (stored as
`BundleState.tenantBaseUrl`), so a single bundle is portable across
customers. When the manifest does include a `tenant.baseUrl`, the desktop
app uses it as the default placeholder in the input — handy for
demo/test bundles, never required.

```jsonc
{
  // Optional. Pre-fills the user's "Tenant URL" input. Omit it on
  // standard bundles meant to ship across multiple customers.
  "baseUrl": "https://customer.app.heads.com",
}
```

### `auth`

```jsonc
{
  "methods": ["api-key", "oauth2-client-credentials"],
  "scopes": ["retail:read", "pos:read"], // display only
}
```

### `Parameter`

All parameters share `name`, `label`, optional `description`,
`required`, and `template`. The discriminator is `type`.

`template` is an optional path-substitution wrapper. When set, a
non-empty value is inserted via `template.replace('{value}', value)`
before being substituted into `{name}` placeholders. An unset/empty
value substitutes as `""`. This lets a single parameter conditionally
inject an entire operator chain — perfect for optional filters:

```jsonc
{
  "name": "createdByAgent",
  "type": "apiFetched",
  "template": "~where(createdBy/identifiers/com.heads.seedID={value})",
  // ...
}
// path: "/api/v1/products{createdByAgent}"
//   picked → "/api/v1/products~where(createdBy/identifiers/com.heads.seedID=admin)"
//   unset  → "/api/v1/products"
```

Booleans use their own `trueValue`/`falseValue` mechanism and ignore
`template`.

Type-specific fields:

- `string` — `default?`, `placeholder?`, `pattern?` (regex string)
- `number` — `default?`, `min?`, `max?`, `step?`
- `boolean` — `default` (false), `trueValue` (`"true"`), `falseValue` (`"false"`). Rendered as a checkbox. When the parameter appears in a `{name}` placeholder, the substituted string is `trueValue` or `falseValue`. This lets a single checkbox toggle a CommerceOS operator on/off without procedural logic:
  ```jsonc
  {
    "name": "includeInactive",
    "label": "Include inactive products",
    "type": "boolean",
    "default": false,
    "trueValue": "",
    "falseValue": "~where(status=Active)",
  }
  // path: "/api/v1/products{includeInactive}"
  ```
- `date` — `default?` (string, `today`, `yesterday`, `startOfMonth`, `startOfYear`)
- `dateRange` — `defaultFrom?`, `defaultTo?`
- `enum` — `options: [{ value, label }]`, `default?`, `multiple?`
- `apiFetched` — options fetched from the API:
  ```jsonc
  {
    "type": "apiFetched",
    "request": {
      "path": "/api/v1/pos-terminals~select(identifiers,name)",
      "query": {},
      "headers": {},
    },
    "recordsExpr": "items", // optional; navigates response to the array of records
    "valueExpr": "identifiers/com.heads.posID",
    "labelExpr": "name",
    "cacheTtlSeconds": 600,
  }
  ```
  `valueExpr` and `labelExpr` are dot-paths into each returned record. `recordsExpr` is an optional dot-path that navigates to the array of records inside the response — omit it when the response is already an array (the common case for CommerceOS collection endpoints).

`name` must be a valid identifier (`[a-zA-Z_][a-zA-Z0-9_]*`). It is
referenced by `endpoint.path` placeholders (`{name}`) and by
`endpoint.requires`.

### `MappedTypeRef`

```jsonc
{
  "name": "com.example.z-report-row",
  "file": "mapped-types/z-report-row.json", // optional; omit to reference one already installed on the tenant
  "install": true, // install on the tenant if missing
  "docs": {
    // optional; per-column documentation surfaced as Excel header notes
    "Z-report ID": "Sequential identifier per POS terminal. Must be gap-free per SKVFS 2014:9.",
    "Sales gross": "Total sale amount in the period, including VAT.",
  },
}
```

`docs` keys match the output column names (i.e. the keys of the
mapped-type body). When present, the runtime attaches each description
as a hover note on the corresponding Excel header cell. The validator
warns when `docs` is partially populated — every body key should have a
matching description and every doc entry should map to a real column,
otherwise the hover-help drifts away from the actual export shape.

Referenced files must be valid mapped type JSON bodies (see the
[CommerceOS reference](https://github.com/ByHeads/commerceos-api-reference/blob/main/reference/mapped-types.md)).
The validator warns if `identifiers.mappedTypeName` in the file does not
match the manifest entry.

When `install: true`, every `install: true` mapped type is upserted in a
single `PUT /api/v1/mapped-types` call with the array body
`[<mapped-type-1>, <mapped-type-2>, ...]`. The CommerceOS collection
endpoint idempotently creates or replaces each entry by
`identifiers.mappedTypeName`. Bundle authors who don't want tenant-side
edits overwritten should suffix the mapped-type name with a version
(`com.example.row.v2`) on updates so a new entry is created instead.

### `Endpoint`

```jsonc
{
  "id": "z-reports",
  "label": "Z-Reports",
  "description": "...",
  "method": "GET",
  "path": "/api/v1/z-reports~where(date={date})~map(com.example.z-report-row)",
  "query": { "extra": "value" },
  "headers": { "X-Foo": "bar" },
  "mappedType": "com.example.z-report-row",
  "fetchFormat": "ndjson",
  "requires": ["date", "posTerminal"],
  "outputs": [
    { "format": "csv", "filename": "z-{date}.csv", "delimiter": ";", "encoding": "utf-8-bom" },
    { "format": "xlsx", "filename": "z-{date}.xlsx", "sheetName": "Z" },
  ],
}
```

- `path` supports `{parameterName}` substitution.
- `requires` lists parameter names that must be set before the endpoint runs.
- `fetchFormat` is the wire format requested from CommerceOS. One of:
  - `json` (default) — `Accept: application/json`. Small collections, single record.
  - `ndjson` — `Accept: application/x-ndjson`. Streamed records; recommended for large collections.
  - `csv` — `Accept: text/csv`. CommerceOS serializes rows server-side. The response is written verbatim to `csv` outputs and fed through the CSV→XLSX converter for `xlsx` outputs. `json` and `ndjson` outputs are rejected at validation time in this mode.
- `mappedType` references a mapped type by name. The runtime appends `~map(<mappedType>)` to the resolved path as the **last** operator when the path does not already contain `~map(`. Two ways to use it:
  1. Declare `mappedType` and leave `path` clean — typical case, recommended.
  2. Embed `~map(...)` (and any operators that should follow it, e.g. `~take(10)`) directly in `path` for finer control. The runner will not double-apply.

### Output formats

All output `filename` values support `{parameterName}` substitution and a
synthetic `{endpointId}` token.

| `format` | Extra options                                                                                                                                              |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `csv`    | `delimiter` (one of `,` `;` `\t` `\|`), `quote`, `includeHeader`, `encoding` (`utf-8`, `utf-8-bom`, `latin1`, `windows-1252`), `lineEnding` (`lf`, `crlf`) |
| `xlsx`   | `sheetName`, `includeHeader`, `autoDetectTypes`                                                                                                            |
| `ndjson` | —                                                                                                                                                          |
| `json`   | `pretty`                                                                                                                                                   |

Excel files are produced on the client by converting an intermediate CSV
to XLSX (via `exceljs`) — no Excel installation is required. Every sheet
gets the same default template: a bold, light-gray, frozen header row;
auto-fitted column widths (capped at ~60 chars); slightly increased
header height; and Excel-side type detection for numbers and ISO dates.

### Column headers must be human-readable

Every key in a mapped-type body becomes a column header in the resulting
CSV/XLSX. **Bundle authors are required to use natural-language labels,
not code identifiers.** The validator emits a warning for keys that
start lowercase (`name`, `productName`, `created_by`) or contain
camelCase humps (`ProductName`).

```jsonc
// GOOD — readable column headers
{
  "body": {
    "Name": "name",
    "Price": "prices~first/amount",
    "Product group": "parentGroup/name",
    "Status": "status",
  },
}

// BAD — code-looking headers, validator will warn
{
  "body": {
    "name": "name",
    "price": "prices~first/amount",
    "productGroup": "parentGroup/name",
  },
}
```

### Multi-sheet workbooks

For one XLSX file fed by **multiple endpoints**, declare a `workbooks[]`
entry at the manifest root instead of (or in addition to) per-endpoint
XLSX outputs:

```jsonc
{
  "endpoints": [
    { "id": "products" /* fetchFormat: "csv", outputs: [] */ },
    { "id": "productGroups" /* fetchFormat: "csv", outputs: [] */ },
    { "id": "vatCodes" /* fetchFormat: "csv", outputs: [] */ },
  ],
  "workbooks": [
    {
      "filename": "catalog-overview.xlsx",
      "sheets": [
        { "endpoint": "products", "name": "Products" },
        { "endpoint": "productGroups", "name": "Groups" },
        { "endpoint": "vatCodes", "name": "VAT codes" },
      ],
      "autoDetectTypes": true,
      "includeHeader": true,
    },
  ],
}
```

Rules:

- Each `sheet.endpoint` must reference a declared endpoint id.
- `sheet.name` defaults to the endpoint's `label`. Sheet names must be
  unique within a workbook.
- `workbook.filename` supports `{parameterName}` placeholders. It must
  end in `.xlsx`.
- The runtime fetches each endpoint **once** per run and feeds the same
  bytes/records into every consumer: per-endpoint `outputs[]` AND every
  workbook sheet that references it. An endpoint can be referenced by
  multiple workbooks.
- An endpoint may declare `outputs: []` when it only feeds a workbook —
  the validator enforces that every endpoint is consumed somewhere.
- If an endpoint fails mid-run, its sheets are skipped (with a warning)
  but the rest of the workbook is still written.

When `endpoint.fetchFormat: "csv"` is used, CommerceOS produces the CSV
server-side and the runtime writes the bytes straight to disk. In that
mode the per-output CSV options (`delimiter`, `quote`, `encoding`,
`lineEnding`, `includeHeader`) are **ignored** — non-default values
surface as a validator warning.

## Path placeholders

Wherever you write `{name}` in `endpoint.path` or `output.filename`,
`name` must be a declared parameter. Unknown placeholders fail validation.

## Storage & lookup

Installed bundles live under the Electron `userData` directory:

- macOS: `~/Library/Application Support/Heads Extractor/bundles/<id>/`
- Windows: `%APPDATA%\Heads Extractor\bundles\<id>\`
- Linux: `~/.config/Heads Extractor/bundles/<id>/`

Importing a bundle replaces the existing install with the same `id`.

## Credentials

Credentials are entered per-bundle in the app and stored using Electron's
`safeStorage` (Keychain / DPAPI / libsecret). They are never persisted in
plaintext. The bundle file itself never contains credentials.

## Validation

```bash
pnpm validate-bundle ./path/to/bundle      # directory
pnpm validate-bundle ./path/to/x.heads-bundle
```

Validation enforces:

- The manifest parses against the schema (Zod).
- `endpoint.requires` only references declared parameters.
- `endpoint.path` placeholders only reference declared parameters.
- Each `MappedTypeRef.file` exists in the archive and is valid JSON.
- Warnings for `mappedTypeName` mismatches and unshipped mapped types.
