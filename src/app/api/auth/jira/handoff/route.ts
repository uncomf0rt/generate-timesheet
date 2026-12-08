import { type NextRequest, NextResponse } from 'next/server';
import { openCookie } from '@/lib/server/cookieCrypto';
import { getJiraConfig, type JiraConfig, MissingEnvError } from '@/lib/server/env';
import { deleteOAuthCookie, HANDOFF_COOKIE } from '@/lib/server/oauthCookies';

/**
 * Hand the freshly issued token over to the app.
 *
 * The token sits in an httpOnly cookie until the browser asks for it, so it
 * never touches a URL. It is deliberately NOT deleted here: the user may still
 * be typing their passphrase, and a reload before unlocking must not lose it.
 * The client acknowledges with DELETE once the token is safely encrypted in the
 * local envelope.
 */
export async function POST(req: NextRequest) {
  const sealed = req.cookies.get(HANDOFF_COOKIE)?.value;
  if (!sealed) {
    return NextResponse.json({ error: 'no_handoff' }, { status: 404 });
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

  const plain = openCookie(config.cookieSecret, 'jira-handoff', sealed);
  if (!plain) {
    return NextResponse.json({ error: 'no_handoff' }, { status: 404 });
  }

  try {
    return NextResponse.json({ token: JSON.parse(plain) });
  } catch {
    return NextResponse.json({ error: 'no_handoff' }, { status: 404 });
  }
}

/** Called by the client once the token has been written to the encrypted envelope. */
export async function DELETE() {
  const res = new NextResponse(null, { status: 204 });
  deleteOAuthCookie(res.cookies, HANDOFF_COOKIE);
  return res;
}
