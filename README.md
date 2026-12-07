# Kala

Generate timesheets from Azure DevOps commits and Jira issues.

## Setup

```bash
bun install
cp .env.example .env
bun run dev
```

### Jira (optional)

The app can pull your Jira issues to fill the timesheet. Connecting uses
[Atlassian OAuth 2.0 (3LO)](https://developer.atlassian.com/cloud/oauth/getting-started/implementing-oauth-3lo/).

1. Create an OAuth 2.0 (3LO) app at <https://developer.atlassian.com/console/apps>.
2. Under **Authorization → OAuth 2.0 (3LO) → Configure**, add the *Jira platform REST API*
   (read) and the *Jira user* permissions. `offline_access` is required for refresh tokens.
3. Add the callback URL — it must match `JIRA_REDIRECT_URI` exactly:
   - local: `http://localhost:3000/api/auth/jira/callback`
   - production: `https://your-app.vercel.app/api/auth/jira/callback`
4. Copy the client id and secret into `.env`:

   ```
   JIRA_CLIENT_ID="..."
   JIRA_CLIENT_SECRET="..."
   JIRA_REDIRECT_URI="http://localhost:3000/api/auth/jira/callback"
   SESSION_SECRET="..."   # optional, see .env.example
   ```

The token is exchanged on the server and then stored **only in your browser**, encrypted with a
key derived from the passphrase you set in the app. It never touches a URL, a log file or the
server database. To revoke access on Atlassian's side, remove the app from
<https://id.atlassian.com/manage-profile/apps>.

## Contributors

<table>
<tbody>
<tr>
    <td align="center">
        <a href="https://github.com/rizkyliandika">
            <img src="https://avatars.githubusercontent.com/u/52333369?v=4" width="100;" alt="rizkyliandika"/>
            <br />
            <sub><b>rizkyliandika</b></sub>
        </a>
    </td>
    <td align="center">
        <a href="https://github.com/dimsp4">
            <img src="https://avatars.githubusercontent.com/u/68719274?v=4" width="100;" alt="dimsp4"/>
            <br />
            <sub><b>dimsp4</b></sub>
        </a>
    </td>
    <td align="center">
        <a href="https://github.com/yosyoss">
            <img src="https://avatars.githubusercontent.com/u/47955811?v=4" width="100;" alt="yosyoss"/>
            <br />
            <sub><b>yosyoss</b></sub>
        </a>
    </td>
</tr>
</tbody>
</table>
