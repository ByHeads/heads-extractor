import {
  applyAuth,
  fetchOAuthToken,
  isTokenValid,
  type AuthState,
  type Credentials,
} from './auth.js';
import { ApiError, AuthError, NetworkError } from './errors.js';
import { iterateNdjson } from './ndjson.js';

export interface RetryPolicy {
  /** Maximum retry attempts (in addition to the initial request). Default 3. */
  maxAttempts: number;
  /** Base backoff in ms; exponential growth between retries. Default 500. */
  baseDelayMs: number;
  /** Max single delay in ms (cap on exponential growth and Retry-After). Default 30s. */
  maxDelayMs: number;
}

const DEFAULT_RETRY: RetryPolicy = {
  maxAttempts: 3,
  baseDelayMs: 500,
  maxDelayMs: 30_000,
};

export interface CommerceOsClientOptions {
  baseUrl: string;
  credentials: Credentials;
  /** Override for tests. */
  fetchImpl?: typeof fetch;
  /** Optional user-agent suffix appended to requests. */
  userAgent?: string;
  /** Default per-request timeout in ms. 0/undefined disables. */
  defaultTimeoutMs?: number;
  /** Retry policy for idempotent (GET/HEAD) requests. */
  retry?: Partial<RetryPolicy>;
}

export interface RequestOptions {
  path: string;
  query?: Record<string, string | undefined>;
  headers?: Record<string, string>;
  accept?: 'application/json' | 'application/x-ndjson' | 'text/csv';
  signal?: AbortSignal;
  /** Per-request timeout override in ms; falls back to the client default. */
  timeoutMs?: number;
}

type Method = 'GET' | 'POST' | 'PUT' | 'HEAD' | 'DELETE';

export class CommerceOsClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly userAgent: string;
  private readonly defaultTimeoutMs: number;
  private readonly retry: RetryPolicy;
  private auth: AuthState;

  constructor(opts: CommerceOsClientOptions) {
    this.baseUrl = stripTrailingSlash(opts.baseUrl);
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.userAgent = opts.userAgent ?? 'heads-extractor';
    this.defaultTimeoutMs = opts.defaultTimeoutMs ?? 60_000;
    this.retry = { ...DEFAULT_RETRY, ...opts.retry };
    this.auth = { credentials: opts.credentials };
  }

  /** Issue a simple `GET /api/v1/void` to validate credentials + base URL. */
  async ping(signal?: AbortSignal): Promise<void> {
    const res = await this.request({ path: '/api/v1/void', signal });
    if (!res.ok) throw await toApiError(res, 'ping failed');
  }

  async getJson<T = unknown>(opts: RequestOptions): Promise<T> {
    const res = await this.request({ ...opts, accept: 'application/json' });
    if (!res.ok) throw await toApiError(res, `GET ${opts.path}`);
    return (await res.json()) as T;
  }

  async *streamNdjson(opts: RequestOptions): AsyncIterableIterator<unknown> {
    // Streams must not impose a wall-clock timeout — long collections legitimately
    // take many minutes. The caller's signal handles cancellation.
    const res = await this.request({
      ...opts,
      accept: 'application/x-ndjson',
      timeoutMs: 0,
    });
    if (!res.ok) throw await toApiError(res, `STREAM ${opts.path}`);
    if (!res.body) throw new NetworkError('response had no body');
    yield* iterateNdjson(res.body, opts.signal);
  }

  async getCsv(opts: RequestOptions): Promise<string> {
    const res = await this.request({ ...opts, accept: 'text/csv' });
    if (!res.ok) throw await toApiError(res, `GET-CSV ${opts.path}`);
    return res.text();
  }

  async head(opts: RequestOptions): Promise<{ status: number; ok: boolean }> {
    const res = await this.request({ ...opts, method: 'HEAD' });
    return { status: res.status, ok: res.ok };
  }

  async postJson<T = unknown>(opts: RequestOptions & { body: unknown }): Promise<T> {
    const res = await this.request({
      ...opts,
      method: 'POST',
      accept: 'application/json',
      contentType: 'application/json',
      body: JSON.stringify(opts.body),
    });
    if (!res.ok) throw await toApiError(res, `POST ${opts.path}`);
    return (await res.json()) as T;
  }

  async putJson<T = unknown>(opts: RequestOptions & { body: unknown }): Promise<T> {
    const res = await this.request({
      ...opts,
      method: 'PUT',
      accept: 'application/json',
      contentType: 'application/json',
      body: JSON.stringify(opts.body),
    });
    if (!res.ok) throw await toApiError(res, `PUT ${opts.path}`);
    return (await res.json()) as T;
  }

  /** GET a single resource and return `undefined` on 404 rather than throw. */
  async getJsonIfExists<T = unknown>(opts: RequestOptions): Promise<T | undefined> {
    const res = await this.request({ ...opts, accept: 'application/json' });
    if (res.status === 404) return undefined;
    if (!res.ok) throw await toApiError(res, `GET ${opts.path}`);
    return (await res.json()) as T;
  }

  private async ensureToken(signal?: AbortSignal): Promise<void> {
    if (this.auth.credentials.kind !== 'oauth2-client-credentials') return;
    if (isTokenValid(this.auth.token, Date.now())) return;
    const token = await fetchOAuthToken(
      this.baseUrl,
      this.auth.credentials.clientId,
      this.auth.credentials.clientSecret,
      this.fetchImpl,
    );
    if (signal?.aborted) throw new NetworkError('aborted');
    this.auth = { ...this.auth, token };
  }

  private async request(
    opts: RequestOptions & {
      method?: Method;
      contentType?: string;
      body?: BodyInit;
    },
  ): Promise<Response> {
    await this.ensureToken(opts.signal);
    const url = buildUrl(this.baseUrl, opts.path, opts.query);
    const method: Method = opts.method ?? 'GET';
    const idempotent = method === 'GET' || method === 'HEAD';
    const headers = new Headers(opts.headers);
    applyAuth(headers, this.auth);
    headers.set('User-Agent', this.userAgent);
    if (opts.accept) headers.set('Accept', opts.accept);
    if (opts.contentType) headers.set('Content-Type', opts.contentType);

    const timeoutMs = opts.timeoutMs ?? this.defaultTimeoutMs;
    let attempt = 0;
    const maxAttempts = idempotent ? this.retry.maxAttempts : 0;

    for (;;) {
      const signal = composeSignals(opts.signal, timeoutMs);
      let res: Response;
      try {
        res = await this.fetchImpl(url, { method, headers, body: opts.body, signal });
      } catch (err) {
        if (opts.signal?.aborted) throw new NetworkError('aborted', err);
        if (attempt >= maxAttempts) throw new NetworkError(`request to ${url} failed`, err);
        await sleep(backoffDelay(this.retry, attempt), opts.signal);
        attempt++;
        continue;
      }

      if (shouldRetry(res.status) && attempt < maxAttempts) {
        const wait = retryAfterMs(res) ?? backoffDelay(this.retry, attempt);
        await sleep(Math.min(wait, this.retry.maxDelayMs), opts.signal);
        attempt++;
        continue;
      }

      return res;
    }
  }
}

function composeSignals(user: AbortSignal | undefined, timeoutMs: number): AbortSignal | undefined {
  if (!timeoutMs || timeoutMs <= 0) return user;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!user) return timeoutSignal;
  // AbortSignal.any is Node 20.3+ / Electron 30+.
  return AbortSignal.any([user, timeoutSignal]);
}

function shouldRetry(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

function retryAfterMs(res: Response): number | undefined {
  const header = res.headers.get('retry-after');
  if (!header) return undefined;
  const asInt = Number(header);
  if (Number.isFinite(asInt)) return asInt * 1000;
  const asDate = Date.parse(header);
  if (Number.isFinite(asDate)) return Math.max(0, asDate - Date.now());
  return undefined;
}

function backoffDelay(policy: RetryPolicy, attempt: number): number {
  const exp = policy.baseDelayMs * 2 ** attempt;
  const jitter = Math.floor(exp * 0.2 * Math.random());
  return Math.min(exp + jitter, policy.maxDelayMs);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    if (signal) {
      const onAbort = (): void => {
        clearTimeout(timer);
        reject(new NetworkError('aborted'));
      };
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

function buildUrl(
  baseUrl: string,
  path: string,
  query?: Record<string, string | undefined>,
): string {
  const url = new URL(path.startsWith('/') ? path : `/${path}`, baseUrl);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v != null) url.searchParams.append(k, v);
    }
  }
  return url.toString();
}

function stripTrailingSlash(s: string): string {
  return s.endsWith('/') ? s.slice(0, -1) : s;
}

interface CommerceOsErrorBody {
  code?: string;
  message?: string;
  details?: unknown;
}

async function toApiError(res: Response, context: string): Promise<ApiError> {
  let body: unknown;
  try {
    const text = await res.text();
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  } catch {
    body = undefined;
  }
  const Ctor = res.status === 401 || res.status === 403 ? AuthError : ApiError;
  const apiMessage = extractApiMessage(body);
  const suffix = apiMessage ? ` — ${apiMessage}` : '';
  return new Ctor(`${context}: ${res.status} ${res.statusText}${suffix}`, res.status, body);
}

function extractApiMessage(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const b = body as CommerceOsErrorBody;
  if (typeof b.message === 'string' && b.message.length > 0) {
    return b.code ? `${b.code}: ${b.message}` : b.message;
  }
  if (typeof b.code === 'string') return b.code;
  return undefined;
}
