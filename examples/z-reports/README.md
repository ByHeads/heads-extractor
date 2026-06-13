# Example bundle: Z-Reports & Cash Register Reports

Demonstrates the major bundle features:

- Two mapped types shipped with the bundle (under `mapped-types/`).
- A `date` parameter with a sensible default (`yesterday`).
- A `posTerminal` parameter whose options are fetched from the API at runtime via `/pos-terminals`.
- Two endpoints, both NDJSON-streamed, with CSV + Excel outputs.

## Validate

```bash
pnpm validate-bundle ./examples/z-reports
```

## Test it in the app

In dev mode, just drag-and-drop the `examples/z-reports` directory onto the
running Electron window. For a packaged distribution, zip the directory and
rename it to `z-reports.heads-bundle`:

```bash
cd examples/z-reports
zip -r ../z-reports.heads-bundle .
```
