# garmin-runner-sync

On-demand Garmin Personal API sync for Running Tracker, deployed as a Vercel Node.js function. The function runs only when the tracker calls `POST /api/sync`; it does not poll or run on a schedule. It leaves the existing `garmin-service` worker untouched.

## Request

The tracker sends the current Supabase access token in `Authorization: Bearer <access-token>`.

For a runner syncing their own account, send an empty JSON object. The service resolves the runner by the verified Supabase auth email. A coach or admin can target a runner they manage:

```json
{"runnerId":"<target runner UUID>"}
```

The service validates the token with Supabase and checks `public.owns_runner(uuid)` or `public.can_manage_runner(uuid)` using the caller's authenticated session before loading the target runner's Garmin credentials. The runner ID in the request is never treated as proof of access.

Successful response (split count is the number of saved per-kilometre rows):

```json
{"ok":true,"runnerId":"...","activitiesSynced":12,"splitsCreated":10,"startDate":"2026-01-01","endDate":"2026-12-26"}
```

Runs are upserted into `public.activities` using `(runner_id, garmin_activity_id)`. Existing `import_state` values are preserved, so imported or ignored runs are not reset. The service creates/updates `garmin_connections` and records `sync_requests` status. Garmin keys and tokens are never written to Supabase.

## Vercel environment variables

Set these in the Vercel project settings for Preview/Production as appropriate:

| Variable | Purpose |
| --- | --- |
| `SUPABASE_URL` | Tracker Supabase project URL |
| `SUPABASE_ANON_KEY` | Public Supabase key, used only with the caller's bearer token for auth and access checks |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key used to write activity and sync status rows; never prefix with `NEXT_PUBLIC_` |
| `RUNNER_CREDENTIALS_JSON` | Server-only JSON array mapping each runner email to `runnerId` and Garmin `apiKey` |
| `TRACKER_ORIGIN` | Exact browser origin allowed to call the endpoint, e.g. `https://tracker.example.com` |
| `GARMIN_BACKFILL_DAYS` | Optional initial history window, defaults to 365 and is capped at 3650 |
| `GARMIN_API_BASE` | Optional Garmin Personal API base URL |

Credential format:

```json
[
  {"email":"sumit@example.com","runnerId":"<Sumit's runner UUID>","apiKey":"<Sumit's Garmin Personal API key>"},
  {"email":"coach@example.com","runnerId":"<coach's own runner UUID>","apiKey":"<coach's Garmin Personal API key>"}
]
```

Use the exact login email returned by Supabase Auth, though matching is case-insensitive. Put the complete JSON value in Vercel's encrypted environment settings, not in source control or a client-side environment variable. New or changed runner mappings require updating the Vercel secret and redeploying. A future vault-backed mapping can remove that redeploy step.

## Local development

1. Copy `.env.example` to `.env.local` and fill in real values. Do not commit `.env.local`.
2. Install packages with `npm install`.
3. Start with `npm run dev`.
4. From a signed-in tracker session, call `POST http://localhost:3000/api/sync` with the bearer token. For browser calls, set `TRACKER_ORIGIN` to the local tracker origin.

Deploy this directory as its own Vercel project. The function allows up to 300 seconds per invocation, which is the normal maximum on Vercel Hobby and can be raised on eligible paid plans. A large initial backlog is capped at 20 Garmin pages (1,980 activities); if it exceeds the cap, narrow `GARMIN_BACKFILL_DAYS` and sync again. Subsequent syncs use a three-day overlap from `sync_cursor` to catch late uploads and edits.

## Current scope

- Syncs running activity summaries: local start time, distance, duration, average/max HR, and a small whitelisted raw summary.
- Downloads FIT files only for 5K/10K time-trial candidate distances and extracts kilometre splits into `activity_splits`.
- Upserts are idempotent and scoped to the mapped runner.
- Full FIT sensor detail storage in `activity_details` is not included in this first version.
- Credential entries are deployment secrets, so adding a runner means changing the secret and redeploying.
