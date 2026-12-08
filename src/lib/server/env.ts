/**
 * Server-side environment resolution for the Jira OAuth flow.
 *
 * Deliberately dependency-free — the app has no schema validation library and
 * adding one for a handful of variables is not worth the install.
 *
 * Everything here is server-only: it reads `process.env` and must never be
 * imported from a client component.
 */

const CALLBACK_PATH = '/api/auth/jira/callback';

export class MissingEnvError extends Error {
  constructor(public readonly missing: string[]) {
    super(`Missing required environment variables: ${missing.join(', ')}`);
    this.name = 'MissingEnvError';
  }
}

export interface JiraConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** Key material for sealing the OAuth cookies. Never leaves the server. */
  cookieSecret: string;
}

/** Read a trimmed, non-empty env var. */
function readEnv(name: string): string | undefined {
  const value = process.env[name];
  if (!value) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Resolve the callback URL registered in the Atlassian console.
 *
 * `VERCEL_URL` is the *preview* deployment URL on Vercel (a random subdomain per
 * deploy), while `VERCEL_PROJECT_PRODUCTION_URL` is the stable production one.
 * A mismatch between this value and the console is the most common cause of
 * Atlassian's "redirect_uri mismatch" error.
 */
export function resolveRedirectUri(): string {
  const explicit = readEnv('JIRA_REDIRECT_URI');
  if (explicit) return explicit;

  const productionUrl = readEnv('VERCEL_PROJECT_PRODUCTION_URL');
  if (productionUrl) return `https://${productionUrl}${CALLBACK_PATH}`;

  const vercelUrl = readEnv('VERCEL_URL');
  if (vercelUrl) return `https://${vercelUrl}${CALLBACK_PATH}`;

  if (process.env.NODE_ENV === 'production') {
    throw new MissingEnvError(['JIRA_REDIRECT_URI']);
  }

  return `http://localhost:3000${CALLBACK_PATH}`;
}

/**
 * Collect the Jira OAuth configuration, failing loudly when something is absent.
 *
 * Call this from inside a route handler, never at module scope — a module-scope
 * call would break `next build` on machines without secrets.
 */
export function getJiraConfig(): JiraConfig {
  const missing: string[] = [];

  const clientId = readEnv('JIRA_CLIENT_ID');
  if (!clientId) missing.push('JIRA_CLIENT_ID');

  const clientSecret = readEnv('JIRA_CLIENT_SECRET');
  if (!clientSecret) missing.push('JIRA_CLIENT_SECRET');

  if (!clientId || !clientSecret) {
    throw new MissingEnvError(
      missing.length > 0 ? missing : ['JIRA_CLIENT_ID', 'JIRA_CLIENT_SECRET']
    );
  }

  let redirectUri: string;
  try {
    redirectUri = resolveRedirectUri();
  } catch (error) {
    if (error instanceof MissingEnvError) throw new MissingEnvError(error.missing);
    throw error;
  }

  if (process.env.NODE_ENV === 'production') {
    if (!redirectUri.startsWith('https://')) {
      throw new MissingEnvError(['JIRA_REDIRECT_URI (must use https:// in production)']);
    }
    if (!redirectUri.endsWith(CALLBACK_PATH)) {
      throw new MissingEnvError([`JIRA_REDIRECT_URI (must end with ${CALLBACK_PATH})`]);
    }
  }

  // A dedicated secret is nicer (rotating the Atlassian secret then leaves
  // in-flight OAuth cookies alone), but falling back to the client secret keeps
  // the app working without any extra configuration.
  const cookieSecret = readEnv('SESSION_SECRET') ?? clientSecret;

  return { clientId, clientSecret, redirectUri, cookieSecret };
}
