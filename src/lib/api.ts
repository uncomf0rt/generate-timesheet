import axios from 'axios';
import { ADOProject, Config, OAuthToken } from './types';

// Helper to create Basic Auth token from PAT
const createBasicAuth = (pat: string) => {
  return `Basic ${Buffer.from(`:${pat}`).toString('base64')}`;
};

// Parse a comma-separated email string into a trimmed, non-empty array.
// "a@x.com, b@x.com,," -> ["a@x.com", "b@x.com"]
export const parseEmails = (input: string): string[] =>
  input
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

// Jira OAuth endpoints
export const initiateJiraOAuth = async () => {
  try {
    const { data } = await axios.get('/api/auth/jira/authorize-url');
    return data.url as string;
  } catch (error: any) {
    const code = error.response?.data?.error;
    if (code === 'client_not_configured') {
      const missing = error.response?.data?.missing ?? [];
      throw new Error(`Konfigurasi Jira di server belum lengkap (${missing.join(', ')}).`);
    }
    throw new Error('Gagal memulai koneksi ke Jira. Silakan coba lagi.');
  }
};

/**
 * Fetch the token issued by the OAuth callback.
 *
 * The server keeps it in an httpOnly cookie until we ask for it, so it never
 * appears in a URL. Returns null when there is nothing to hand over.
 */
export const fetchJiraHandoff = async (): Promise<OAuthToken | null> => {
  try {
    const { data } = await axios.post('/api/auth/jira/handoff');
    return (data.token as OAuthToken) ?? null;
  } catch (error: any) {
    if (error.response?.status === 404) return null;
    throw error;
  }
};

/** Tell the server the token has been stored safely and the cookie can go. */
export const ackJiraHandoff = async (): Promise<void> => {
  try {
    await axios.delete('/api/auth/jira/handoff');
  } catch {
    // The cookie expires on its own; failing to acknowledge is not fatal.
  }
};

export const refreshJiraToken = async (refreshToken: string) => {
  const { data } = await axios.post('/api/auth/jira/refresh', { refreshToken });
  return data.token as OAuthToken;
};

// Azure DevOps API (using PAT)
export const getAdoProjects = async (pat: string, org: string) => {
  const { data } = (await axios.get('/api/ado/projects', {
    headers: {
      Authorization: createBasicAuth(pat),
    },
    params: { org },
  })) as any;
  return data.projects as ADOProject[];
};

export const getAdoRepos = async (config: Config) => {
  const {
    data: { repositories },
  } = (await axios.post('/api/ado/repos', {
    organization: config.adoOrg,
    project: config.adoProject,
    pat: config.azurePat,
  })) as any;
  return repositories;
};

export const getAdoCommits = async (config: Omit<Config, 'jiraToken'> & { repoId: string }) => {
  const authors = parseEmails(config.adoEmail);
  if (authors.length === 0) {
    return [];
  }
  const {
    data: { commits },
  } = (await axios.post('/api/ado/commits', {
    organization: config.adoOrg,
    project: config.adoProject,
    repoId: config.repoId,
    pat: config.azurePat,
    searchCriteria: {
      authors,
      fromDate: config.startDate,
      toDate: config.endDate,
    },
  })) as any;
  return commits;
};

// Jira API (using OAuth)
export const getJiraTasks = async (config: Config) => {
  if (!config.jiraToken?.access_token) {
    return [];
  }

  const jql = `assignee = currentUser() AND updated >= ${config.startDate} AND updated <= ${config.endDate}`;

  try {
    const { data } = await axios.post(
      '/api/jira/search',
      { jql },
      {
        headers: {
          Authorization: `Bearer ${config.jiraToken.access_token}`,
        },
      }
    );
    return data.issues;
  } catch (error: any) {
    // If 401 (token expired/invalid), throw specific error so caller can handle
    if (error.response?.status === 401) {
      throw new Error('JIRA_TOKEN_EXPIRED');
    }
    console.error('Failed to fetch Jira tasks', error);
    return [];
  }
};

export const getHolidays = async (year: number, month: number) => {
  try {
    const { data } = await axios.get(`/api/holidays`, {
      params: {
        year,
        month: month + 1,
      },
    });
    return data;
  } catch (_error) {
    return [];
  }
};
