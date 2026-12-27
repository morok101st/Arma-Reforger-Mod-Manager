# API and automation

This page describes the current development build. The authenticated OpenAPI schema at `/api/openapi.json` is the exhaustive route and payload reference for the deployed build.

## Authentication and permissions

The frontend proxies `/api/...`; `/api` redirects to authenticated `/api/docs`. Health and login/configuration/OIDC entry/callback flows are reachable without an existing session. Management routes require the signed HttpOnly `armm_session` cookie, not a bearer token. Production cookies require HTTPS. Origin validation applies to unsafe methods; a supplied Origin must match the deployment allowlist.

An illustrative login request (replace the example credentials; protect your cookie file):

```bash
curl --fail-with-body --cookie-jar cookies.txt   --header 'Content-Type: application/json'   --data '{"username":"service-account","password":"replace-with-real-password"}'   https://armm.example.com/api/auth/login

curl --fail-with-body --cookie cookies.txt   'https://armm.example.com/api/mods?modset_id=42'
```

Use explicit `modset_id` for automation so another tab cannot change the intended context. Read/export/job-status requires read access; mod edits and refresh requests require write access; source-modset deletion and grant management require owner/admin access. Inaccessible modsets return 404; read-only writes return 403; invalid/disabled sessions return 401. A service account is an ordinary account with group grants, not a special API-token identity.

## Appearance

`PATCH /api/auth/theme` with `{ "theme_preference": "dark" }` or `"light"`, and `PATCH /api/auth/accent` with `{ "accent_color": "green" }` or `"blue"`, store the signed-in user's choice. The accent color applies to light mode only. `GET /api/auth/me` returns both.

## Individual manual checks

```text
POST /api/mods/{mod_id}/refresh-job?modset_id=42
GET  /api/refresh-jobs?modset_id=42
```

The asynchronous POST returns 202 and the new or existing active job. Poll GET, match `mod_id`/`attempt`, and wait for `succeeded` or `failed`; then reread mod data as needed. Do not repeatedly POST to poll: a POST after a terminal state starts another attempt. Jobs are scoped by mod and modset. Failed/interrupted jobs permit a later explicit retry. Status includes timestamps and a retryable error, not raw provider exceptions.

`POST /api/mods/{mod_id}/refresh?modset_id=42` retains the synchronous 0.2.5 `ModRead` response and joins the same active job. Proxy/client timeouts may still affect this route; disconnecting does not cancel accepted work. The failure status stays 502 with a generic retryable message.

`POST /api/refresh?modset_id=42` is a separate synchronous bulk check of the authorized modset. Bulk/scheduled checks and metadata work after edits do not use the individual manual-job deduplication path. No manual check sends Discord update alerts. See [job lifecycle and upgrade](manual-refresh-upgrade.md).

## Selected version updates

**Development endpoint.** Send `POST /api/modsets/{modset_id}/version-updates` with write access to the modset and a JSON array containing only the selected mods:

```json
[{"id":"DE00000000000001","current_version":"1.4.0","latest_version":"1.5.0"}]
```

Use the installed and latest known versions from `GET /api/mods?modset_id=42`. The update requires each selected mod to be installed in this modset, editable there, and eligible for an upgrade. Success returns `{"updated":1}`. If any selection is stale or no longer eligible, the request returns 409 and applies none of the updates. Reload the mod list and review the selection before retrying.

## User administration

Administrator `PATCH /api/users/{user_id}` accepts optional changed fields:

```json
{
  "role": "user",
  "is_active": true,
  "group_ids": [2, 3],
  "password": "replace-with-real-password"
}
```

Role, status, memberships, password and the success audit entry commit together; failure rolls them back. Omitted fields stay unchanged. An empty `group_ids` array removes memberships; null, duplicate or unknown IDs are rejected. Passwords require 12–256 characters. Password/role/status changes invalidate sessions as applicable; membership-only changes are enforced on subsequent requests without a password reset.

Existing `PUT /api/admin/users/{user_id}/groups` and `PATCH /api/users/{user_id}/password` remain available. Group management is under `/api/admin/groups`. Its administrator-only GET response includes membership and `modset_grants` with `modset_id`, `modset_name` and `permission` (`read` or `write`). Signed-in `/api/groups` exposes names and IDs. Owners/admins manage `/api/modsets/{modset_id}/group-permissions`.

## Export and pagination

Export uses `GET /api/modsets/{modset_id}/export`. Entries are `{modId, name, version}` and include only installed versions. Save a complete order with `PUT /api/modsets/{modset_id}/export-order` and `{ "mod_ids": ["FIRST_ID", "SECOND_ID"] }`. `export_position` in mod responses is the 1-based final position (null for uninstalled entries). Incomplete or stale lists return 409, duplicate IDs return 400, and following mode forbids changing relative parent order. See [parent/child modsets](parent-child-modsets.md) for permission and inheritance rules. Existing numeric `PATCH /api/modsets/{modset_id}/load-order` and per-mod `load_order` calls remain compatible.

Modset activity and administrator audit reads support `limit`/`offset`. On `GET /api/audit`, the optional `category` parameter filters the full audit log before pagination. Supported values are `auth`, `user`, `modset`, `mod`, `integration` and `failures`. Omit it to list all categories. Browser navigation uses `modset`, while the API uses `modset_id`; see [URL examples](user-guide.md#links-keyboard-access-and-recovery).

## Modset import

Import is two steps and needs a login. `POST /api/modsets/import/validate` with `{ "mod_ids": [...] }` checks up to 8 mods per request against the Workshop (at most 8 Workshop lookups at once across all requests) and returns `modId`, `status` (`ok`, `not_found`, `unavailable`), `source` (`database` if a modset already uses the mod, else `workshop`), `name`, `latest_version`, known `versions` and `dependencies` for each. `GET /api/modsets/import/name-available?name=...` returns `{ "available": true }`. Metadata checked within the last 24 hours is reused. Validate the listed mods first, then the dependencies they return.

`POST /api/modsets/import` with `{ "name": "Server A", "mods": [{ "modId": "...", "version": "1.0.0" }] }` creates a private modset in one step without contacting the Workshop. It accepts exported entries, up to 1000; `version` is optional and must be three numbers such as `1.0.0` if set. It returns 409 if the name exists or a mod has not been validated, and 422 for duplicate or malformed IDs.

## Sync access

Version 0.2.8 adds export-only bearer keys and `armm-sync.json` with a server-generated `exportPath`. Starting in 1.1.0, administrators can enable a valid existing key and renew a key through separate endpoints. See [sync access](sync-access.md) for authentication, endpoints, import fields and parent/child permissions. Existing session-authenticated routes retain their permissions.
