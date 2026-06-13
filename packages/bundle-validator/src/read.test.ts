import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import { readBundle } from './read.js';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'bundle-validator-'));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('readBundle (directory)', () => {
  it('reads a flat bundle directory', async () => {
    await fs.writeFile(path.join(tmp, 'manifest.json'), '{"x":1}');
    await fs.mkdir(path.join(tmp, 'mapped-types'));
    await fs.writeFile(path.join(tmp, 'mapped-types', 'row.json'), '{"a":2}');
    const source = await readBundle(tmp);
    expect(source.files.get('manifest.json')?.toString()).toBe('{"x":1}');
    expect(source.files.get('mapped-types/row.json')?.toString()).toBe('{"a":2}');
  });

  it('rejects a directory without a manifest', async () => {
    await expect(readBundle(tmp)).rejects.toThrow(/manifest\.json/);
  });
});
