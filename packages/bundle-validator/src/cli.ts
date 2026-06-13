#!/usr/bin/env node
import process from 'node:process';
import { BundleManifest } from '@heads-extractor/bundle-schema';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { readBundle } from './read.js';
import { validateBundle, type ValidationIssue } from './validate.js';

interface ValidateOptions {
  target: string;
  strict: boolean;
  json: boolean;
}

async function cmdValidate(opts: ValidateOptions): Promise<number> {
  let source;
  try {
    source = await readBundle(opts.target);
  } catch (err) {
    if (opts.json) {
      process.stdout.write(
        JSON.stringify({ ok: false, error: (err as Error).message, issues: [] }) + '\n',
      );
    } else {
      process.stderr.write(`error: ${(err as Error).message}\n`);
    }
    return 1;
  }

  const result = validateBundle(source);
  const effectivelyOk = opts.strict
    ? result.issues.length === 0
    : result.issues.every((i) => i.severity !== 'error');

  if (opts.json) {
    process.stdout.write(
      JSON.stringify(
        {
          ok: effectivelyOk,
          manifest: result.manifest
            ? {
                id: result.manifest.id,
                name: result.manifest.name,
                version: result.manifest.version,
              }
            : undefined,
          issues: result.issues,
        },
        null,
        2,
      ) + '\n',
    );
    return effectivelyOk ? 0 : 1;
  }

  for (const issue of result.issues) {
    const prefix = issue.severity === 'error' ? 'error' : 'warn ';
    process.stdout.write(`${prefix} ${issue.path}: ${issue.message}\n`);
  }
  if (effectivelyOk) {
    const name = result.manifest?.name ?? 'unnamed';
    const version = result.manifest?.version ?? '?';
    const warnings = result.issues.filter((i) => i.severity === 'warning').length;
    const suffix = warnings > 0 ? ` (${warnings} warning${warnings === 1 ? '' : 's'})` : '';
    process.stdout.write(`ok    "${name}" v${version} — bundle is valid${suffix}\n`);
    return 0;
  }
  const failureKind = opts.strict ? 'failed --strict (warnings count as errors)' : 'has errors';
  process.stdout.write(`FAIL  bundle ${failureKind}\n`);
  return 1;
}

function cmdSchema(): number {
  const schema = zodToJsonSchema(BundleManifest, {
    name: 'BundleManifest',
    $refStrategy: 'root',
  });
  process.stdout.write(JSON.stringify(schema, null, 2) + '\n');
  return 0;
}

function printHelp(): void {
  process.stdout.write(
    [
      'usage: heads-validate <command> [options]',
      '',
      'commands:',
      '  validate <bundle>       Validate a .heads-bundle file or directory (default)',
      '  schema                  Emit JSON Schema for manifest.json',
      '',
      'options (validate):',
      '  --strict                Treat warnings as errors',
      '  --json                  Emit machine-readable JSON result',
      '  -h, --help              Show this help',
      '',
    ].join('\n'),
  );
}

function parseArgs(argv: string[]): {
  command: 'validate' | 'schema' | 'help';
  target?: string;
  strict: boolean;
  json: boolean;
} {
  const args = argv.slice(2);
  let command: 'validate' | 'schema' | 'help' = 'validate';
  let target: string | undefined;
  let strict = false;
  let json = false;
  for (const arg of args) {
    if (arg === '-h' || arg === '--help') return { command: 'help', strict, json };
    if (arg === 'schema') {
      command = 'schema';
      continue;
    }
    if (arg === 'validate') {
      command = 'validate';
      continue;
    }
    if (arg === '--strict') {
      strict = true;
      continue;
    }
    if (arg === '--json') {
      json = true;
      continue;
    }
    if (arg.startsWith('-')) {
      process.stderr.write(`unknown option: ${arg}\n`);
      return { command: 'help', strict, json };
    }
    target = arg;
  }
  return { command, target, strict, json };
}

async function main(argv: string[]): Promise<number> {
  const parsed = parseArgs(argv);

  if (parsed.command === 'help') {
    printHelp();
    return 0;
  }
  if (parsed.command === 'schema') {
    return cmdSchema();
  }
  if (!parsed.target) {
    printHelp();
    return 1;
  }
  return cmdValidate({ target: parsed.target, strict: parsed.strict, json: parsed.json });
}

main(process.argv).then(
  (code) => process.exit(code),
  (err) => {
    process.stderr.write(`unexpected error: ${(err as Error).stack ?? err}\n`);
    process.exit(2);
  },
);

// Unused, but referenced for IDE go-to-symbol on issue type.
export type { ValidationIssue };
