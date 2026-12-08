import { randomBytes } from 'node:crypto';
import { type NextRequest, NextResponse } from 'next/server';
import { sealCookie } from '@/lib/server/cookieCrypto';
import { getJiraConfig, type JiraConfig, MissingEnvError } from '@/lib/server/env';
import { buildAuthorizeUrl, createPkcePair } from '@/lib/server/jiraOAuth';
import {
  deleteOAuthCookie,
  OAUTH_STATE_COOKIE,
  oauthCookieOptions,
} from '@/lib/server/oauthCookies';

/**
 * Start the OAuth dance.
 *
 * The state and the PKCE verifier are sealed into an httpOnly cookie instead of
 * being handed to the browser, so the callback can validate them without any
 * client-side state.
 */
export async function GET(req: NextRequest) {
  // Touching the request cookies keeps this route request-time. Without it,
  // Cache Components would prerender it and freeze the PKCE challenge.
  const previousState = req.cookies.get(OAUTH_STATE_COOKIE);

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

  const state = randomBytes(32).toString('base64url');
  const { codeVerifier, codeChallenge } = createPkcePair();

  const sealed = sealCookie(
    config.cookieSecret,
    'oauth-state',
    JSON.stringify({ state, codeVerifier, createdAt: Date.now() })
  );

  const res = NextResponse.json({
    url: buildAuthorizeUrl({
      clientId: config.clientId,
      redirectUri: config.redirectUri,
      state,
      codeChallenge,
    }),
  });

  if (previousState) {
    // A new attempt replaces whatever the previous one left behind.
    deleteOAuthCookie(res.cookies, OAUTH_STATE_COOKIE);
  }
  res.cookies.set(OAUTH_STATE_COOKIE, sealed, oauthCookieOptions());

  return res;
}
