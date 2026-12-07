import { type NextRequest, NextResponse } from 'next/server';
import { getJiraConfig, type JiraConfig, MissingEnvError } from '@/lib/server/env';
import { AtlassianOAuthError, refreshAtlassianToken, toClientToken } from '@/lib/server/jiraOAuth';

/**
 * Refresh an expired access token.
 *
 * Atlassian rotates refresh tokens: the `refresh_token` in the response is a
 * new one and replaces the token that was used, so the client must persist the
 * whole token object again.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const refreshToken = body?.refreshToken;

  if (!refreshToken || typeof refreshToken !== 'string') {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }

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

  try {
    const tokenResponse = await refreshAtlassianToken(config, refreshToken);
    return NextResponse.json({ token: toClientToken(tokenResponse) });
  } catch (error) {
    if (error instanceof AtlassianOAuthError) {
      // `invalid_grant` means the refresh token is dead — the user has to
      // connect to Jira again.
      console.error('[jira-oauth] token refresh rejected:', error.code, error.message);
      const status = error.code === 'invalid_grant' ? 401 : 502;
      return NextResponse.json({ error: 'refresh_failed', code: error.code }, { status });
    }
    console.error('[jira-oauth] token refresh failed:', error);
    return NextResponse.json({ error: 'refresh_failed' }, { status: 502 });
  }
}
