import { describe, it, expect } from 'vitest';
import { iterateNdjson } from './ndjson.js';

function streamFromChunks(chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(enc.encode(c));
      controller.close();
    },
  });
}

describe('iterateNdjson', () => {
  it('parses one object per line', async () => {
    const stream = streamFromChunks(['{"a":1}\n{"b":2}\n']);
    const out: unknown[] = [];
    for await (const v of iterateNdjson(stream)) out.push(v);
    expect(out).toEqual([{ a: 1 }, { b: 2 }]);
  });

  it('handles partial lines split across chunks', async () => {
    const stream = streamFromChunks(['{"a"', ':1}\n{"b":', '2}\n']);
    const out: unknown[] = [];
    for await (const v of iterateNdjson(stream)) out.push(v);
    expect(out).toEqual([{ a: 1 }, { b: 2 }]);
  });

  it('handles trailing line without newline', async () => {
    const stream = streamFromChunks(['{"a":1}\n{"b":2}']);
    const out: unknown[] = [];
    for await (const v of iterateNdjson(stream)) out.push(v);
    expect(out).toEqual([{ a: 1 }, { b: 2 }]);
  });

  it('skips blank lines', async () => {
    const stream = streamFromChunks(['{"a":1}\n\n{"b":2}\n']);
    const out: unknown[] = [];
    for await (const v of iterateNdjson(stream)) out.push(v);
    expect(out).toEqual([{ a: 1 }, { b: 2 }]);
  });
});
