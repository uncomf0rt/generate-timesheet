import { type NextRequest, NextResponse } from 'next/server';
import { openCookie, sealCookie } from '@/lib/server/cookieCrypto';
import { getJiraConfig, type JiraConfig, MissingEnvError } from '@/lib/server/env';
import {
  AtlassianOAuthError,
  exchangeAuthorizationCode,
  toClientToken,
} from '@/lib/server/jiraOAuth';
import {
  deleteOAuthCookie,
  HANDOFF_COOKIE,
  OAUTH_STATE_COOKIE,
  oauthCookieOptions,
} from '@/lib/server/oauthCookies';

interface OAuthSession {
  state: string;
  codeVerifier: string;
  createdAt: number;
}

const SESSION_TTL_MS = 10 * 60 * 1000;

/**
 * Atlassian redirects here once the user has (or has not) granted access.
 *
 * The token never travels in the URL: it is sealed into an httpOnly cookie and
 * the browser is redirected back to the app with a plain `jira_handoff=1` flag.
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const code = params.get('code');
  const state = params.get('state');
  const atlassianError = params.get('error');

  const redirectWithError = (errorCode: string) => {
    const res = NextResponse.redirect(new URL(`/?jira_error=${errorCode}`, req.url));
    deleteOAuthCookie(res.cookies, OAUTH_STATE_COOKIE);
    return res;
  };

  let config: JiraConfig;
  try {
    config = getJiraConfig();
  } catch (error) {
    if (error instanceof MissingEnvError) {
      console.error('[jira-oauth] missing server configuration:', error.missing);
      return NextResponse.json(
        { error: 'client_not_configured', missing: error.missing },
        { status: 500 }
      );
    }
    throw error;
  }

  const sealed = req.cookies.get(OAUTH_STATE_COOKIE)?.value;
  const session = sealed ? openCookie(config.cookieSecret, 'oauth-state', sealed) : null;

  let parsed: OAuthSession | null = null;
  try {
    parsed = session ? (JSON.parse(session) as OAuthSession) : null;
  } catch {
    parsed = null;
  }

  if (!parsed) return redirectWithError('session_expired');
  if (Date.now() - parsed.createdAt > SESSION_TTL_MS) return redirectWithError('session_expired');
  if (!state || state !== parsed.state) return redirectWithError('invalid_state');
  if (atlassianError) return redirectWithError(atlassianError);
  if (!code) return redirectWithError('missing_code');

  try {
    const tokenResponse = await exchangeAuthorizationCode(config, code, parsed.codeVerifier);
    const sealedToken = sealCookie(
      config.cookieSecret,
      'jira-handoff',
      JSON.stringify(toClientToken(tokenResponse))
    );

    const res = NextResponse.redirect(new URL('/?jira_handoff=1', req.url));
    res.cookies.set(HANDOFF_COOKIE, sealedToken, oauthCookieOptions());
    deleteOAuthCookie(res.cookies, OAUTH_STATE_COOKIE);
    return res;
  } catch (error) {
    if (error instanceof AtlassianOAuthError) {
      console.error('[jira-oauth] token exchange failed:', error.code, error.message);
    } else {
      console.error('[jira-oauth] token exchange failed:', error);
    }
    return redirectWithError('token_exchange_failed');
  }
}
