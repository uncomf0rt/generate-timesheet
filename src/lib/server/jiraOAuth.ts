/**
 * Atlassian OAuth 2.0 (3LO) helpers — server-only.
 *
 * Flow implemented here:
 *   1. build the authorize URL with PKCE (S256) + `prompt=consent`
 *   2. exchange the authorization code (plus the PKCE verifier) for a token
 *   3. refresh that token when it expires
 *
 * Docs: https://developer.atlassian.com/cloud/oauth/getting-started/implementing-oauth-3lo/
 */

import { createHash, randomBytes } from 'node:crypto';
import type { OAuthToken } from '../types';
import type { JiraConfig } from './env';

const AUTHORIZE_URL = 'https://auth.atlassian.com/authorize';
const TOKEN_URL = 'https://auth.atlassian.com/oauth/token';

/**
 * `offline_access` is what makes Atlassian return a refresh token.
 * `read:jira-work` / `read:jira-user` are *classic* scopes, hence the
 * `audience=api.atlassian.com` below — granular scopes would use
 * `audience=atlassian.com` with different scope names.
 */
const SCOPES = 'read:jira-work read:jira-user offline_access';
const AUDIENCE = 'api.atlassian.com';

export interface AtlassianTokenResponse {
  access_token: string;
  refresh_token?: string;
  token_type?: string;
  expires_in?: number;
  scope?: string;
}

/** An error returned by Atlassian's token endpoint. */
export class AtlassianOAuthError extends Error {
  constructor(
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'AtlassianOAuthError';
  }
}

/** Generate a PKCE pair (RFC 7636). */
export function createPkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge };
}

/**
 * Build the URL the browser is sent to.
 *
 * `prompt=consent` is required by Atlassian — without it the consent screen is
 * skipped and the user may end up on their Atlassian dashboard instead of the
 * Accept/Deny page.
 */
export function buildAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const query = new URLSearchParams({
    client_id: params.clientId,
    response_type: 'code',
    redirect_uri: params.redirectUri,
    scope: SCOPES,
    state: params.state,
    prompt: 'consent',
    audience: AUDIENCE,
    code_challenge: params.codeChallenge,
    code_challenge_method: 'S256',
  });

  // URLSearchParams encodes spaces as "+", which Atlassian does not decode as a
  // space inside the scope list. Send "%20" instead.
  const encoded = query.toString().replace(/\+/g, '%20');
  return `${AUTHORIZE_URL}?${encoded}`;
}

async function requestToken(
  config: JiraConfig,
  body: Record<string, string>
): Promise<AtlassianTokenResponse> {
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      ...body,
    }),
  });

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const code = payload?.error ?? 'unknown_error';
    const description = payload?.error_description ?? 'Atlassian rejected the token request';
    throw new AtlassianOAuthError(code, description);
  }

  if (!payload?.access_token) {
    throw new AtlassianOAuthError('invalid_response', 'Atlassian returned no access token');
  }

  return payload as AtlassianTokenResponse;
}

/** Exchange an authorization code (with its PKCE verifier) for a token. */
export function exchangeAuthorizationCode(
  config: JiraConfig,
  code: string,
  codeVerifier: string
): Promise<AtlassianTokenResponse> {
  return requestToken(config, {
    grant_type: 'authorization_code',
    code,
    code_verifier: codeVerifier,
    redirect_uri: config.redirectUri,
  });
}

/**
 * Exchange a refresh token for a fresh token pair.
 *
 * Atlassian rotates refresh tokens: the token in the response replaces the one
 * that was used, and the old one stops working immediately.
 */
export function refreshAtlassianToken(
  config: JiraConfig,
  refreshToken: string
): Promise<AtlassianTokenResponse> {
  return requestToken(config, {
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
}

/**
 * Normalise Atlassian's response into the shape the client stores.
 *
 * `expires_in` is a duration in seconds, so we also derive an absolute
 * `expires_at` (epoch ms) — comparing a duration against `Date.now()` is the
 * classic way to treat every token as expired.
 */
export function toClientToken(response: AtlassianTokenResponse): OAuthToken {
  const expiresIn = response.expires_in ?? 3600;
  return {
    access_token: response.access_token,
    refresh_token: response.refresh_token,
    token_type: response.token_type ?? 'Bearer',
    expires_in: expiresIn,
    expires_at: Date.now() + expiresIn * 1000,
    scope: response.scope,
  };
}
