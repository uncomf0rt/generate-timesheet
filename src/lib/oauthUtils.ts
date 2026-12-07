import * as api from './api';
import * as crypto from './crypto';
import * as secureStorage from './secureStorage';
import type { OAuthToken } from './types';

const TOKEN_EXPIRY_BUFFER = 5 * 60 * 1000; // 5 minutes before actual expiry

/**
 * Check if a token is expired or about to expire.
 *
 * Atlassian reports `expires_in` as a duration in seconds, so expiry is stored
 * as an absolute timestamp (`expires_at`, epoch ms) when the token is issued.
 * A token without `expires_at` (e.g. one stored by an older version of the app)
 * counts as expired so it gets refreshed or re-connected.
 */
export function isTokenExpired(token?: OAuthToken): boolean {
  if (!token?.expires_at) return true;
  return Date.now() >= token.expires_at - TOKEN_EXPIRY_BUFFER;
}

// Shared between concurrent callers so the health check and the generator do
// not both spend the same rotating refresh token.
let refreshInFlight: Promise<OAuthToken | null> | null = null;

async function performRefresh(refreshToken: string): Promise<OAuthToken | null> {
  try {
    const fresh = await api.refreshJiraToken(refreshToken);
    return fresh ?? null;
  } catch (error: any) {
    console.error('Failed to refresh Jira token:', error?.message ?? error);
    return null;
  } finally {
    refreshInFlight = null;
  }
}

/**
 * Ensure the Jira token is valid, refreshing it when needed.
 *
 * The returned token is a *new* object when a refresh happened: Atlassian
 * rotates refresh tokens, so the caller must persist the result — the old
 * refresh token stops working immediately.
 *
 * `force` refreshes even when the token has not expired yet. That is needed
 * when Atlassian rejects a token that is still within its lifetime (revoked
 * grant, changed permissions, …).
 */
export async function ensureJiraTokenValid(
  token?: OAuthToken,
  options?: { force?: boolean }
): Promise<OAuthToken | null> {
  if (!token) return null;

  if (!options?.force && !isTokenExpired(token)) return token;
  if (!token.refresh_token) return null;

  if (!refreshInFlight) {
    refreshInFlight = performRefresh(token.refresh_token);
  }

  return refreshInFlight;
}

/**
 * Internal helper: load the current payload, apply a mutation, and re-save.
 * Throws if no envelope exists or the key does not match.
 */
async function mutatePayload(
  key: CryptoKey,
  mutator: (payload: secureStorage.SecurePayload) => void
): Promise<secureStorage.SecurePayload> {
  const envelope = secureStorage.loadEnvelope();
  if (!envelope) throw new Error('No encrypted envelope exists. Set up a passphrase first.');
  const payloadJson = await crypto.decrypt(key, envelope.payload);
  const payload = JSON.parse(payloadJson) as secureStorage.SecurePayload;
  mutator(payload);
  await secureStorage.savePayload(key, payload);
  return payload;
}

/**
 * Store Jira OAuth token inside the encrypted envelope.
 */
export async function storeJiraToken(key: CryptoKey, token: OAuthToken): Promise<void> {
  await mutatePayload(key, (payload) => {
    payload.jiraToken = token;
  });
}

/**
 * Retrieve Jira OAuth token from the encrypted envelope.
 */
export async function retrieveJiraToken(key: CryptoKey): Promise<OAuthToken | undefined> {
  const envelope = secureStorage.loadEnvelope();
  if (!envelope) return undefined;
  const payloadJson = await crypto.decrypt(key, envelope.payload);
  const payload = JSON.parse(payloadJson) as secureStorage.SecurePayload;
  return payload.jiraToken;
}

/**
 * Clear Jira OAuth token from the encrypted envelope.
 */
export async function clearJiraToken(key: CryptoKey): Promise<void> {
  await mutatePayload(key, (payload) => {
    payload.jiraToken = undefined;
  });
}
