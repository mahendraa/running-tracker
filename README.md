# Running Tracker

Weekly mileage and 5K / 10K time-trial splits for every runner, with a team dashboard.

Same architecture as your other app:

```
Running Tracker web app   Next.js 15 + React 19 + TypeScript
        |
Supabase client           @supabase/ssr (auth + database requests)
        |
Supabase backend          Auth + PostgreSQL (Row Level Security)
   profiles          display name, role, weekly km target
   runners           one row per runner (linked to an account or coach-managed)
   weekly_mileage    legacy weekly totals
   daily_mileage     km per runner per date
   time_trials       5K / 10K trials with one split per km
```

## Roles

- The first account that signs up becomes the **coach**. Later accounts are **runners**.
- Every new account gets its own runner record automatically.
- Everyone signed in can read all team data.
- Coaches add or remove runners and edit anyone's mileage and trials.
- Runners edit only their own runner's data.
- To promote someone: `update public.profiles set role = 'coach' where id = '<user uuid>';`

## 1. Supabase

Use a **separate Supabase project** for this app. The migration creates a `profiles` table and an
`auth.users` trigger, which would clash with another app's tables in the same project (the script stops
with an error rather than changing them).

1. Create a project, then open **SQL Editor** and run the SQL migrations in `supabase/migrations` in filename order.
   (Or with the Supabase CLI: `supabase link --project-ref <ref>` then `supabase db push`.)
2. **Authentication > URL Configuration**: set *Site URL* to your public address, for example
   `https://runs.example.com`, and add `https://runs.example.com/auth/callback` to *Redirect URLs*.
3. **Authentication > Providers > Email**: leave *Confirm email* on for public sites. Turn it off for a
   private team if you do not want to configure email delivery.
4. Copy the project URL and anon key from **Project Settings > API**.

### Garmin sync and review

The dashboard's **Garmin sync** tab calls the on-demand `garmin-runner-sync` Vercel service for the
selected runner. New runs appear in **Review new runs** before they affect mileage. **Add to tracker**
marks a run imported and recalculates that date's mileage; **Ignore** keeps it out. Candidate 5K/10K
activities include per-kilometre splits.

The Garmin tables and worker role are migrations `0012` and `0013`. Run `0014_garmin_review_workflow.sql`
in the Supabase SQL Editor to enable the atomic review action. Configure `NEXT_PUBLIC_GARMIN_SYNC_URL`
with the deployed service URL. The Vercel service's environment variables hold each runner's mapped
Garmin key and tracker runner ID; coaches/admins can sync selected runners they are authorized to manage.

## 2. Deploy with Docker (recommended)

```bash
cp .env.example .env        # fill in NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY
docker compose up -d --build
```

The app listens on port 3000. `GET /api/health` returns `{"ok":true}` and is used by the container
healthcheck. The two `NEXT_PUBLIC_*` values are compiled into the browser bundle, so rebuild after
changing them.

### Reverse proxy and HTTPS

Put nginx, Caddy or Traefik in front and forward the original host and scheme, because the app uses
them to build redirect links. nginx example:

```nginx
server {
  server_name runs.example.com;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

Caddy: `runs.example.com { reverse_proxy 127.0.0.1:3000 }`

## Without Docker

```bash
npm ci
cp .env.example .env.local   # then fill in the two values
npm run build
cp -r public .next/standalone/public
cp -r .next/static .next/standalone/.next/static
PORT=3000 HOSTNAME=0.0.0.0 node .next/standalone/server.js
```

Run it under systemd or pm2 so it restarts on boot.

## Local development

```bash
npm install
cp .env.example .env.local
npm run dev     # http://localhost:3000
```

## Project layout

```
app/                    pages and routes (dashboard, login, auth callback, sign out, health)
components/             Dashboard, Tiles, MileageGrid, TrialPanel, SplitChart, Roster, Forms
lib/supabase/           browser, server and middleware clients
lib/stats.ts            weekly totals, averages, personal bests, split pattern
middleware.ts           refreshes the session and sends signed-out visitors to /login
supabase/migrations/    schema, triggers and Row Level Security policies
Dockerfile, docker-compose.yml
```
