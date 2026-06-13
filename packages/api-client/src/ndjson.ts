/**
 * Convert a ReadableStream of NDJSON bytes into an async iterator of parsed
 * JSON values. Handles partial lines split across chunks and a trailing
 * line without a newline. If `signal` is provided, an abort cancels the
 * underlying reader so the HTTP stream is torn down.
 */
export async function* iterateNdjson(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncIterableIterator<unknown> {
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  const abortHandler = (): void => {
    void reader.cancel();
  };
  signal?.addEventListener('abort', abortHandler);
  try {
    for (;;) {
      if (signal?.aborted) return;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line.length > 0) yield JSON.parse(line);
      }
    }
    buffer += decoder.decode();
    const tail = buffer.trim();
    if (tail.length > 0) yield JSON.parse(tail);
  } finally {
    signal?.removeEventListener('abort', abortHandler);
    reader.releaseLock();
  }
}
