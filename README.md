# The Christmas Spin

A serverless Secret Santa party wheel. Guests check in with the name the host approved, choose whether they are an **Adult** or a **Kid**, spin once, and privately learn who their gift goes to. Names never appear on the wheel, nobody can draw themselves, and every recipient is drawn only once. Adults normally draw adults and kids draw kids; the round falls back to one combined pool when a group is too small for a fair same-group draw.

The site runs on **Vercel**; party state lives in **Supabase Postgres**. There is no local server or offline mode.

## Architecture

```
Browser
  │  same-origin /api/*
  ▼
Vercel Function  api/[...path].mjs
  │  loads the party, runs the game logic, commits with a compare-and-swap
  ▼
Supabase Postgres
  party_state    one JSONB row for the party
  party_backups  snapshots before new rounds / reset events
```

- The browser never receives a Supabase key.
- Each request loads fresh state, and writes commit only if the row's `updated_at` still matches. On a conflict the request reloads and retries, so two simultaneous spins cannot overwrite each other.
- The API function serializes requests per instance; the `updated_at` check covers cross-instance conflicts.
- Stage and admin screens poll for updates instead of holding an SSE connection.

## Requirements

- A Vercel account and a GitHub repository
- A Supabase project (free tier is fine)
- Node.js 20+ only if you want to run `vercel dev` locally
- No build step and no npm runtime dependencies

## Supabase setup

1. Create a project at <https://supabase.com>.
2. Open **SQL Editor → New query**, paste this, and run it:

```sql
create table if not exists public.party_state (
  id text primary key,
  state jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.party_backups (
  id bigint generated always as identity primary key,
  party_id text not null default 'default',
  state jsonb not null,
  reason text,
  created_at timestamptz not null default now()
);

alter table public.party_state enable row level security;
alter table public.party_backups enable row level security;

-- No policies: only the server's secret key may read or write these tables.
revoke all on public.party_state from anon, authenticated;
revoke all on public.party_backups from anon, authenticated;
```

3. Copy **Project URL** and the **Secret key** (older projects: `service_role`) from **Project Settings → API**.

No schema change is needed for concurrency; `updated_at` is used as the revision token.

## Environment variables

Set these in **Vercel → Project → Settings → Environment Variables** (Production and Preview):

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | `https://your-project-ref.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | The Supabase secret key |
| `ADMIN_PASSWORD` | A long, strong host password |
| `SESSION_SECRET` | A long random string used to sign cookies |
| `APP_URL` | Optional public URL override; otherwise derived from the request host |
| `PARTY_ID` | Optional; defaults to `default` |

Generate a session secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Never commit real values. `.env` and `.env.local` are gitignored; only `.env.example` belongs in the repo.

## Deploy to Vercel

1. Push this repository to GitHub.
2. In Vercel, choose **Add New → Project** and import the repo.
3. Framework preset: **Other**. Vercel runs `node scripts/build.mjs`, which copies `public/` to `dist/`; `vercel.json` sets `dist` as the output directory.
4. Add the environment variables above.
5. Deploy.
6. Optionally set `APP_URL` to the assigned `*.vercel.app` domain or a custom domain; without it, the join link and QR code use the request host automatically. Redeploy after changing it.
7. Open `/admin`, sign in with `ADMIN_PASSWORD`, add guests, and open check-in.

`vercel.json` also enables clean URLs (`/admin`, `/stage`), function duration, security headers, and static asset caching.

## Local development

There is no custom Node server. Use the Vercel CLI:

```bash
npm install -g vercel   # once
vercel link             # link this folder to the Vercel project
vercel env pull .env.local
vercel dev
```

`vercel dev` serves `public/` and runs the API function locally. The app still needs internet access for Supabase.

## Party setup

1. Open `/admin` and sign in.
2. Either paste the guest list on **Guests** (pick **Adults** or **Kids** first, then add a batch), or skip it and let guests request a place themselves.
3. Open **check-in** from the Overview panel. You can open it with zero guests when self-registration is on.
4. Share the join QR/link, or put `/stage` on a projector.
5. Guests check in on their own phones or pass one shared tablet, choosing **Adults** or **Kids** before they enter their name.

**Self-registration is on by default.** Guests choose **Not on the list? Request to join**, pick their group, enter their name and an optional wishlist, and wait for approval. Approve or reject requests from **Guests → Join requests**. The host's saved group wins: if a guest checks in under the wrong group, the app asks them to switch to the one set in the console.

**Changing someone's group** is done with **Edit** on their guest row. Moving a guest re-deals only unrevealed matches, so already revealed results never change.

## Guest flow

1. Choose **Adults** or **Kids**, then enter your name. Unknown names are rejected until the host adds or approves them.
2. Not on the list? Request to join with your group and an optional wishlist.
3. The wheel shows only numbered slices, never names.
4. Press **Spin**. The result dialog privately names the person this guest gives a gift to, plus that person's wishlist. In a separated round the wheel only contains people from the guest's own group; in a combined round it contains everyone still eligible.
5. Use **Wishlist** on the play screen, or **Edit wishlist** on the done screen, to update your own wishlist any time.
6. **Next guest** clears the session for a shared tablet. The result stays saved.

If the host locks check-in, new names are refused, but guests who already checked in can still finish. A locked wheel pauses spinning and explains why. When an adult/kid group is too small for a fair same-group draw, the guest page shows a notice and the round continues as one combined pool.

Wishlists are optional and capped at 500 characters. They are visible only to the guest, the host, and the Secret Santa who draws that guest after the draw — never on stage or in the public API.

## Host console

- **Overview** — live counts, Adults/Kids balance, combined-round warning, join QR/link, check-in and wheel locks, self-registration, stage reveal, progress, pending requests.
- **Guests** — add Adults and Kids in batches, filter by group, search, read requested wishlists, approve/reject, edit a name, group and wishlist, remove, reset one draw.
- **Draws** — current pairs with group badges, safe test draw, undo last, new round, CSV/JSON export, backup restore, past rounds.
- **Settings** — title, welcome line, guest limit, self-registration, stage privacy, reset event.

CSV exports include each guest's group and each draw's spinner/recipient groups.

The console signs out after 30 minutes idle; the server-side admin session expires after 2 hours.

## Fairness rules

- Each guest spins once per round.
- Each recipient is drawn once.
- Nobody can draw themselves.
- Hidden matches are dealt as a random derangement and stay server-side.
- **Separated rounds:** every draw stays inside one group, but only when each group has the same number of remaining spinners and recipients. Adults draw adults and kids draw kids.
- **Combined rounds:** if a group has one person, has run out of eligible recipients, or late arrivals unbalance the counts, the rest of the round becomes one combined pool. The host console and stage show a clear warning, and the same no-self / one-prize-per-person rules still apply.
- Existing guests and join requests without a group migrate to **Adults**; the data schema version does not change.
- Adding/removing someone, approving a request, changing a group, or resetting a draw re-deals only unrevealed matches. Revealed results never change.
- **Undo last** reverses only the latest revealed draw.
- **New round** archives the round, saves a backup, and deals fresh hidden matches.

The draw engine, group check-in, join/add groups and re-deal rules have Node tests:

```bash
npm test
```

## Stage and music

`/stage` is a read-only projector view. It polls `/api/stage/state` every ~2.5 seconds and shows the wheel, progress, latest result and join QR.

**Reveal on stage** is off by default; while off, only “A name is sealed” is shown and the giver/recipient are absent from the public stage API.

Both the guest page and the stage have a **music-note toggle** for a synthesized, looping **Jingle Bells** music box. It is off by default, remembered per device, and separate from the wheel sound effects. On mobile the engine starts inside the tap, asks iOS for a `playback` audio session, and keeps a resumed-on-gesture listener alive so audio recovers after the lock screen, a phone call, or switching apps. For a party, use the stage as the single room audio source.

## Phones, tablets and PCs

Guest, host and stage screens are responsive from small phones through projectors. The layout uses dynamic viewport units, safe-area padding for notches and home indicators, 44px+ touch targets, and 16px form fields at coarse pointers so iOS does not zoom the page when a field is focused. Dialogs scroll inside short screens instead of overflowing. All three screens share the same API and work in portrait or landscape.

## Data and backups

The live party is one JSONB row in `public.party_state` (default id `default`). It holds guest names, check-in times, wishlists, hidden assignments, draws, settings and past rounds.

- Every mutation is committed to Supabase before the response is sent.
- **New round** and **Start a new event** insert the previous state into `party_backups` first.
- **Draws → Export** downloads CSV or a full JSON backup; restore accepts the JSON backup.
- To wipe the party, use **Start a new event**. To remove it directly, stop using the app and run `delete from public.party_state where id = 'default';`.

`PARTY_ID` lets you point at a separate row for a second party or tests.

## Security and limits

- The Supabase **secret key** bypasses RLS. It lives only in Vercel environment variables and is never sent to the browser.
- RLS is enabled with no policies; `anon` and `authenticated` privileges are revoked.
- Cookies are `HttpOnly`, `SameSite=Strict`, and `Secure` on Vercel.
- `SESSION_SECRET` must stay stable; changing it signs everyone out.
- Login/check-in rate limits are per function instance, not global. Use a long admin password. For stronger global throttling, add a shared limiter (Upstash/Redis) later.
- This is a party app, not a high-security service. Keep the admin URL and password private.
- Supabase free projects pause after about a week of inactivity. Wake the project before the party.
- Vercel cold starts add roughly a second to the first request after idle.

## Project structure

```
api/index.mjs           single Vercel Function entry point
lib/vercel-handler.mjs   request queue, compare-and-swap commit, response capture
lib/app.mjs              API routes, group-aware game logic
lib/draw.mjs             hidden no-self draw, group matching and fallback
lib/store.mjs            state defaults, migration, normalization, wishlists
lib/store-supabase.mjs   PostgREST adapter and compare-and-swap commit
public/                  guest, admin and stage static site
scripts/check.mjs        syntax checks
scripts/test-draw.mjs    draw engine and migration tests
scripts/test-app.mjs     API group, spin and re-deal tests
scripts/build.mjs        copies public/ to dist/ for Vercel
vercel.json              static output, clean URLs, headers, function config
.env.example             required environment variables
```

## Troubleshooting

- **500 with “environment variable required”** — add the missing variable in Vercel and redeploy.
- **`/admin` 404** — `cleanUrls` requires `public/admin.html`; verify the file moved with the rest of the site.
- **QR points to localhost** — only happens if `APP_URL` is explicitly set to localhost; clear it or set it to the deployed domain.
- **“Party database is unreachable”** — check the Supabase URL/key and whether the project is paused.
- **Stage updates lag** — expected; the stage polls every ~2.5 seconds.
- **Admin session drops after a deploy** — `SESSION_SECRET` changed or is missing; keep it stable.