/**
 * The REST client.
 *
 * Two things it does that a bare `fetch` wrapper would not:
 *
 *  - It refreshes an expired access token *once* and replays the request, so a
 *    15-minute token never surfaces to the player as a random logout.
 *  - It turns the server's structured error envelope into a typed `ApiError`,
 *    so a caller can branch on `code` rather than string-matching a message.
 */

const TOKEN_KEY = 'aetherforge.tokens';

export interface StoredTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function isBrowser(): boolean {
  return typeof window !== 'undefined';
}

export function readTokens(): StoredTokens | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(TOKEN_KEY);
    return raw ? (JSON.parse(raw) as StoredTokens) : null;
  } catch {
    // A private window or blocked storage is a valid state, not an error.
    return null;
  }
}

export function writeTokens(tokens: StoredTokens | null): void {
  if (!isBrowser()) return;
  try {
    if (tokens) window.localStorage.setItem(TOKEN_KEY, JSON.stringify(tokens));
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable; the session simply does not survive a reload */
  }
  window.dispatchEvent(new CustomEvent('aetherforge:auth-changed'));
}

/**
 * All API calls go through Next's rewrite at `/api/backend/*`, so the browser
 * only ever talks to its own origin. That keeps CORS, cookies and the WS
 * handshake identical in development and behind a production proxy.
 */
function url(path: string): string {
  const normalised = path.startsWith('/') ? path : `/${path}`;
  return `/api/backend${normalised}`;
}

let refreshInFlight: Promise<StoredTokens | null> | null = null;

async function refreshTokens(): Promise<StoredTokens | null> {
  const current = readTokens();
  if (!current?.refreshToken) return null;

  // Collapse concurrent refreshes: several parallel 401s must not each burn a
  // rotating refresh token, which would revoke the session outright.
  refreshInFlight ??= (async () => {
    try {
      const response = await fetch(url('/auth/refresh'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: current.refreshToken }),
      });
      if (!response.ok) {
        writeTokens(null);
        return null;
      }
      const body = (await response.json()) as {
        accessToken: string;
        refreshToken: string;
        expiresIn: number;
      };
      const tokens: StoredTokens = {
        accessToken: body.accessToken,
        refreshToken: body.refreshToken,
        expiresAt: Date.now() + body.expiresIn * 1000,
      };
      writeTokens(tokens);
      return tokens;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** Set false for endpoints that must not attach a token. */
  auth?: boolean;
  /** Internal: prevents an infinite refresh loop. */
  _retried?: boolean;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, auth = true, _retried, ...init } = options;

  const headers = new Headers(init.headers);
  if (body !== undefined) headers.set('content-type', 'application/json');
  if (auth) {
    const tokens = readTokens();
    if (tokens?.accessToken) headers.set('authorization', `Bearer ${tokens.accessToken}`);
  }

  let response: Response;
  try {
    response = await fetch(url(path), {
      ...init,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Could not reach the server. Check your connection.');
  }

  if (response.status === 401 && auth && !_retried) {
    const refreshed = await refreshTokens();
    if (refreshed) return apiRequest<T>(path, { ...options, _retried: true });
  }

  if (response.status === 204) return undefined as T;

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const envelope = payload as { error?: { code?: string; message?: string; details?: unknown } };
    throw new ApiError(
      response.status,
      envelope?.error?.code ?? 'UNKNOWN',
      envelope?.error?.message ?? `Request failed (${response.status})`,
      envelope?.error?.details,
    );
  }

  return payload as T;
}

export const api = {
  get: <T>(path: string, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'POST', body }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'PATCH', body }),
  delete: <T>(path: string, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'DELETE' }),
};
