import axios from 'axios';
import { NextRequest } from 'next/server';

const REQUEST_TIMEOUT_MS = 8000;

interface AccessibleResource {
  id: string;
  url?: string;
  name?: string;
}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return Response.json({ valid: false, reason: 'missing_token' }, { status: 401 });
  }

  const token = authHeader.replace('Bearer ', '');

  try {
    const { data } = await axios.get<AccessibleResource[]>(
      'https://api.atlassian.com/oauth/token/accessible-resources',
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        timeout: REQUEST_TIMEOUT_MS,
      }
    );

    if (!data || data.length === 0) {
      return Response.json({ valid: false, reason: 'no_resources' }, { status: 401 });
    }

    return Response.json({
      valid: true,
      cloudId: data[0].id,
      name: data[0].name ?? null,
    });
  } catch (error: any) {
    if (error.response?.status === 401 || error.response?.status === 403) {
      return Response.json({ valid: false, reason: 'unauthorized' }, { status: 401 });
    }
    // Timeout / network problems are not the same as an expired token — the
    // client shows a different message for each.
    return Response.json({ valid: false, reason: 'upstream_error' }, { status: 502 });
  }
}
