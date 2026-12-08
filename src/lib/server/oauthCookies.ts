/**
 * Cookie names, path and lifetime for the Jira OAuth flow.
 *
 * `SameSite=Lax` is deliberate: the callback arrives as a top-level GET
 * redirect from Atlassian, and a `Strict` cookie would not be sent along with
 * it, breaking state validation on every attempt. `Lax` cookies are not sent
 * on cross-site POSTs, so the handoff endpoint cannot be CSRF'd.
 *
 * The path scope keeps both cookies off ordinary page loads.
 */

export const OAUTH_STATE_COOKIE = 'ts_oauth';
export const HANDOFF_COOKIE = 'ts_jira_handoff';
export const COOKIE_PATH = '/api/auth/jira';
export const COOKIE_MAX_AGE = 600; // 10 minutes

export function oauthCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: COOKIE_PATH,
    maxAge: COOKIE_MAX_AGE,
  };
}

/** Remove an OAuth cookie. The path has to match the one it was set with. */
export function deleteOAuthCookie(
  res: { delete: (options: { name: string; path: string }) => void },
  name: string
): void {
  res.delete({ name, path: COOKIE_PATH });
}
