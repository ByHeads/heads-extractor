export type Credentials =
  | { kind: 'api-key'; apiKey: string }
  | { kind: 'oauth2-client-credentials'; clientId: string; clientSecret: string };

export interface TokenCache {
  accessToken: string;
  expiresAt: number; // epoch ms
}

export interface AuthState {
  credentials: Credentials;
  token?: TokenCache;
}

/** Skew applied to token expiry to avoid using a token that is about to expire. */
const TOKEN_EXPIRY_SKEW_MS = 30_000;

export function isTokenValid(token: TokenCache | undefined, now: number): token is TokenCache {
  return !!token && token.expiresAt - TOKEN_EXPIRY_SKEW_MS > now;
}

interface OAuthTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
}

export async function fetchOAuthToken(
  baseUrl: string,
  clientId: string,
  clientSecret: string,
  fetchImpl: typeof fetch = fetch,
): Promise<TokenCache> {
  const url = new URL('/oauth2/v1/token', baseUrl).toString();
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret,
  });
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) {
    throw new Error(`OAuth2 token request failed: ${res.status} ${res.statusText}`);
  }
  const json = (await res.json()) as OAuthTokenResponse;
  return {
    accessToken: json.access_token,
    expiresAt: Date.now() + json.expires_in * 1000,
  };
}

export function applyAuth(headers: Headers, state: AuthState): void {
  if (state.credentials.kind === 'api-key') {
    headers.set('X-Api-Key', state.credentials.apiKey);
    return;
  }
  if (state.token) {
    headers.set('Authorization', `Bearer ${state.token.accessToken}`);
  }
}
