<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Relooking CRM (imported app)

- **Ported, not rewritten.** `src/lib/crm/*` is the original Express/MySQL server moved over unchanged; keep handlers, SQL and response shapes as they are, because the browser code depends on them byte for byte.
- **Screens are served as raw HTML.** `/` and extensionless paths return the original login page or app shell from server handlers; do not rebuild them as React pages or restyle them, the owner requires the look to stay identical.
- **Protected files live in the private storage bucket `crm-private`** (`app.html`, `tresorerie.html`, `official-db.json`, `invoice-facts.json`), never in `public/` or the repo: they embed customer data and are only served after the session check.
- **Database access goes through `db.server.ts`**, which translates the original MySQL statements and calls the `crm_exec` database function with the service role; new queries must use `pool.query` / `getConnection`, not the Data API, so transactions stay atomic.
- **Transactions are replayed.** Inside `beginTransaction`…`commit`, each write is dry-run and the whole batch is committed in one call under the `crm_tx_lock` lease; never hold state between requests.
- **Sign-in is the app's own** (login + password in `relooking_auth_users`, scrypt hashes, HMAC session cookie signed with `RELOOKING_SESSION_SECRET`), because employees have logins without email addresses and are managed from the HR screen; do not swap in Lovable Auth or Supabase Auth.
- **The login page falls back to the session token** (`Authorization: Bearer`, kept in `localStorage`) when the browser drops the session cookie, as in the embedded preview; keep both paths working, because the cookie alone locks users out there.
- **Tables have RLS on and no policies**: only server code reaches them; never add browser-side queries.
- **Text columns use the `crm_ci` collation** (case- and accent-insensitive, like the original database); `LIKE` is rewritten to `crm_fold(...)` by the translator.
