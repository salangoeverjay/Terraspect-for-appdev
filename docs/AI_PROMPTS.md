# AI-Assisted Development Documentation

**Project:** TerraSpec, a land-use suitability decision support system for Panabo City
**AI tools used:** Claude Code (Anthropic) and ChatGPT (OpenAI)

How to read these records:

- **Prompt** is the team's exact words to the AI.
- Where one prompt led to several separate pieces of work, the record names the sub-task Claude Code carried out under that prompt, and says so.
- Records 1–4 (and 4b) come from building the first Next.js + Supabase version (December 2026).
- Records 5–8 come from building the original TerraSpec capstone in Laravel. That code was ported into this repository.
- Record 9 comes from rebuilding the whole Laravel system in Next.js + Supabase (the full port, December 2026). It replaced most of the code described in Records 1–4.

> **Team: before submitting**
> Add your own ChatGPT records using the blank template at the end. The course requires ChatGPT plus Claude Code or Codex. Only record prompts you actually used.

---

## Record 1: Project scaffolding (Next.js + Supabase)

| Field | Entry |
|---|---|
| Phase | Initial project / page scaffolding |
| AI tool | Claude Code |
| Prompt | "make a different file its okay if not laravel framework", sent after explaining that the IT 415 final project must have a live Vercel deployment link |
| Purpose | Create a new version of TerraSpec in a stack that deploys natively on Vercel, without touching the Laravel capstone |

**What the AI did.** It picked Next.js (App Router) + Supabase, the course's bonus stack. It created a separate folder (`D:\terraspec-web`) and ran `create-next-app` with TypeScript, Tailwind and ESLint. It added `@supabase/ssr`, `@supabase/supabase-js` and `maplibre-gl`. It exported the real barangay data and scores from the Laravel database into `data/terraspec-export.json`, so no data was retyped or made up.

**Evaluation: partially correct.**
- The first `create-next-app` call failed because npm package names can't contain capital letters (`TerraSpec-Web`).
- The second call failed during `npm install` with an npm 11 `--allow-scripts` error.
- The template turned on Next.js 16 *Cache Components* by default. That changes how pages that read cookies (like Supabase sessions) must be written.

**What we changed.**
- Renamed the folder to `terraspec-web` and ran `npm install` by hand.
- Turned off `cacheComponents` in `next.config.ts` so the auth pages use the standard dynamic rendering model.
- Read the Next.js 16 docs bundled in `node_modules/next/dist/docs` and confirmed Middleware is now called **Proxy** (`src/proxy.ts`).

---

## Record 2: Database schema, relationships and Row Level Security

| Field | Entry |
|---|---|
| Phase | Backend / database |
| AI tool | Claude Code |
| Prompt | Sub-task carried out under the Record 1 prompt: design the Supabase tables, foreign keys, roles and RLS for authentication, suitability data and site proposals |
| Purpose | Meet the database (3+ related tables) and access control requirements in the database itself, not only in the UI |

**What the AI did.** It wrote [`supabase/schema.sql`](../supabase/schema.sql):

- Seven tables with foreign keys.
- A trigger that creates a `viewer` profile for each new Auth user.
- A `current_user_role()` helper.
- RLS policies for each table.
- Triggers that stop non-admins from changing roles, and stop proposal owners from approving their own proposals.

It also wrote [`scripts/build-seed.mjs`](../scripts/build-seed.mjs), which generates `seed.sql` from the exported data. Two barangay names had to be matched to the map file: `A.O. Floirendo` ↔ `A. O. Floirendo` and `Santo Nino` ↔ `Santo Niño`.

**Evaluation: partially correct.**
- The first role-guard trigger would also have blocked the project owner from promoting the first admin in the SQL Editor, because `auth.uid()` is null there.
- Planners could not see who filed a proposal, because the profiles policy only allowed users to read their own row.

**What we changed.**
- Allowed role changes when `auth.uid()` is null (the SQL Editor).
- Let planners read profiles.
- Wrote `tests/database.test.ts`. It runs the real schema and seed in PGlite (in-memory Postgres) and checks every rule, for example "a viewer can't pre-approve a proposal" and "a viewer can't see other users' proposals". All 13 database tests pass.

---

## Record 3: Suitability map component (frontend)

| Field | Entry |
|---|---|
| Phase | Frontend implementation |
| AI tool | Claude Code |
| Prompt | Sub-task carried out under the Record 1 prompt: build the barangay suitability map, coloured by class for the selected land use, with a legend and a tap-to-see-score panel |
| Purpose | Port TerraSpec's main map feature to React / Next.js |

**What the AI did.** It wrote [`src/components/suitability-map.tsx`](../src/components/suitability-map.tsx):

- A MapLibre map on the CARTO Positron basemap.
- Barangay polygons loaded from `public/panabo_barangays.geojson`.
- Colours applied through feature state, so switching land use doesn't reload the map.
- A legend and a details panel.

**Evaluation: partially correct.**
- TypeScript rejected `import maplibregl from "maplibre-gl"`, because that package has no default export.
- The first version fired a custom `terraspec:ready` map event, which MapLibre's types don't allow.
- ESLint (`react-hooks/set-state-in-effect`) flagged a `setState` call inside an effect.

**What we changed.**
- Switched to `import * as maplibregl`.
- Replaced the custom event with a `ready` state set in the map's `load` callback.
- Derived the selected barangay from props instead of resetting state in an effect.
- Re-ran `tsc` and `eslint` until both were clean, and checked the page in the browser on desktop and mobile widths.

---

## Record 4: Debugging the production build and a score mismatch

| Field | Entry |
|---|---|
| Phase | Debugging / refactoring |
| AI tool | Claude Code |
| Prompt | Sub-task carried out under the Record 1 prompt: run `npm test` and `npm run build`, and fix whatever fails |
| Purpose | Make sure the app builds for Vercel and gives exactly the same results as the Laravel engine |

**Problems found and fixed.**

1. **Build failure.** The error was `Cannot apply unknown utility class 'btn'` (Tailwind CSS 4). Tailwind 4 no longer lets you `@apply` a plain CSS class. The fix was to declare the shared styles (`btn`, `field`, `card` and others) with `@utility` in `globals.css`.
2. **Missing route types.** The errors were `Cannot find name 'PageProps'` and `'LayoutProps'`. Next.js 16 generates these types, so the fix was to run `npx next typegen`; `next build` also does this.
3. **Score mismatch.** The parity test compares all 162 Laravel results with the TypeScript port. One result differed by `0.10000000000000853` percentage points. The cause was that JavaScript's `Math.round` and PHP's `round()` handle floating-point halves differently. The fix was a `round()` helper that rounds half away from zero with an epsilon nudge, like PHP. All 162 results now match.
4. **Dependency conflict.** `vitest` needed `@types/node` ≥ 22.12. Installing `@types/node@^22` fixed it.

**Evaluation: correct after review.** Each fix was confirmed by re-running the failing command. Final state: `npm test` gives 19/19 passing, and `npm run build` succeeds.

---

## Record 4b: Adding the TerraSpec AI chatbot

| Field | Entry |
|---|---|
| Phase | Backend + frontend implementation |
| AI tool | Claude Code |
| Prompt | "ai is working?", then "Yes, add chatbot" after Claude Code explained that the Next.js version had no chatbot yet |
| Purpose | Bring TerraSpec's Gemini assistant into the Next.js version, without exposing the API key and without the assistant making up figures |

**What the AI did.** It ported the main ideas of the Laravel `GeminiClient` and `ChatPromptBuilder`.

Server side:
- A route handler, `/api/chat`, that only signed-in users can call.
- A system prompt built from the live Supabase data: all 162 rankings, barangay facts and the current AHP weights.
- Scope and "don't guess" rules.
- Fallback to the next model when one is out of quota.

Browser side:
- A chat page with suggested questions, a "thinking" state, error messages, and safe formatting of bold text and bullets (no injected HTML).

**Evaluation: correct after testing.**
- 12 unit tests cover message validation, the prompt and the Gemini client, using a fake `fetch`.
- A live test with the real data answered "Where is the best place to build a store?" with **Gredu 74.4%**, **San Nicolas 71.4%** and others, matching the ranking.
- It answered "What is the capital of Japan?" with the off-topic reply.

**What we changed.**
- The chatbot is limited to signed-in users, so strangers can't use up the API quota.
- Message length is capped at 1,000 characters and conversation history at the last 12 turns.

---

## Record 5: Map performance (Laravel capstone, frontend)

| Field | Entry |
|---|---|
| Phase | Frontend implementation |
| AI tool | Claude Code |
| Prompt | "Can you optimize the map" |
| Purpose | The map was slow to load on ordinary connections |

**What the AI did.**
- Measured the load on a simulated 20 Mbps connection.
- Made simplified display copies of the GeoJSON layers.
- Loaded overlays only when the user switches them on, and prefetched a layer when it is toggled.
- Kept overlays on the map when switching basemaps (`transformStyle`).

**Evaluation: correct.** Map data went from 9.5 MB to 3.6 MB, and zoning appeared after about 3.5 s instead of 8 s.

**What we changed.** The first CARTO raster basemap showed "API KEY REQUIRED" tiles, so we kept the CARTO vector style for the Light basemap.

---

## Record 6: AHP Matrix white screen (Laravel capstone, debugging)

| Field | Entry |
|---|---|
| Phase | Debugging |
| AI tool | Claude Code |
| Prompt | "when i press it it white screen and nothing happens" (about the AHP Matrix tab in Admin) |
| Purpose | Fix a crash in the admin panel |

**What the AI did.** It reproduced the crash: a `TypeError` while reading `split`. The cause: the previous tab's rows stayed in state when switching tabs, so the matrix tried to read rows from the wrong table. The fix clears the rows and shows the loading state on every tab switch.

**Evaluation: partially correct.** The AI's first claim that it had tested the fix was wrong. Its automated click test never reached the tab, because tab labels are lowercase in the HTML and only look capitalised through CSS. It said so, fixed the test to compare lowercase labels, and confirmed the fix properly.

**What we changed.** We required a working browser test before accepting the fix.

---

## Record 7: Admin password reset command (Laravel capstone, backend)

| Field | Entry |
|---|---|
| Phase | Backend / database |
| AI tool | Claude Code |
| Prompt | "can't access the temporary password in admin account https://terraspec.laravel.cloud/" |
| Purpose | Recover admin access on the live server without exposing passwords |

**What the AI did.** It added an Artisan command, `terraspec:reset-password {email}`. The command:

- creates a random 14-character temporary password;
- forces a password change at next sign-in;
- rotates the remember token;
- deletes the user's sessions.

It also added four feature tests.

**Evaluation: correct.** The tests pass, and the command worked on Laravel Cloud.

**What we changed.** Nothing in the code. We made sure the password is printed only to the console and never logged or committed.

---

## Record 8: Satellite placeholder tiles (Laravel capstone, debugging)

| Field | Entry |
|---|---|
| Phase | Debugging |
| AI tool | Claude Code |
| Prompt | "when I go satellite and zoom in to till max zoom it will show this" (with a screenshot of the placeholder tiles) |
| Purpose | Stop the satellite basemap from showing "Map data not yet available" tiles |

**What the AI did.** It found that Esri's imagery has no tiles past zoom 18 for Panabo. It set `maxzoom: 18` on the satellite source, so MapLibre over-zooms the last real tiles instead of requesting empty ones.

**Evaluation: correct.** Verified at maximum zoom.

---

## Record 9: Full port of the Laravel system to Next.js + Supabase

| Field | Entry |
|---|---|
| Phase | Scaffolding, backend / database, frontend, debugging (the whole system) |
| AI tool | Claude Code |
| Prompt | "I want to add duplicate terraSpec same to my system laravel but added next.js and supabase", then "Yes, build it" once Claude Code had described the port, then "Parallel subagents" as the way to run the plan |
| Purpose | Make the Next.js + Supabase version a full copy of the Laravel TerraSpec (same screens, data and behaviour) instead of the smaller first version in Records 1–4 |

**What the AI did.** It wrote a plan and worked through it on the `full-port` branch, with one review per task before merging:

1. **Golden fixtures (Task 0).** A script captured the JSON responses of the live Laravel site as fixtures (51 in `tests/fixtures/laravel/`). Every ported route is tested against them.
2. **Schema with RLS (Task 1).** It rebuilt `supabase/schema.sql` around the Laravel tables (same names, columns and ids) plus `profiles`, with Row Level Security on every table, role triggers and `admin_delete_user()`. A script generated `seed.sql` from the Laravel tables. PGlite tests check the rules for each role.
3. **App shell and auth (Task 2).** It copied the Laravel React screens, gave each one a Next.js page, and replaced Laravel's login with Supabase Auth (sign-up gives a viewer; staff pages are checked on the server).
4. **Shared core (Task 2b).** It ported the services every domain uses (suitability scoring, study area, mangrove matcher, Gemini client and chat service, rate limits) into `src/lib/core/`. The scoring matches all 162 stored Laravel analyses (162/162).
5. **Five domains in parallel (Tasks 3–7).** Five subagents each ported one domain in its own git worktree: suitability, places and map, reforestation, AI assistant, and admin and reports. Laravel's three PDFs became print pages.
6. **Reviews.** Each task got its own review; problems were fixed and re-reviewed before the merge. A final review of the whole branch answered "Yes with fixes", and a last fix wave handled its findings and the documentation.

At the end, `npm test` gave 465 passing tests (1 skipped: the live Gemini test), `npx eslint .` had no errors and `npm run build` succeeded.

**Evaluation: partially correct; reviews caught real problems.**
- **Open redirect.** The first `/auth/callback` only checked that `next` started with `/` and not `//`, so a link with `next=/\evil.com` (a backslash, which browsers treat like a slash) could send a user to another site after confirming their email. The Task 2 review found it.
- **Profile emails exposed.** The Task 1 schema let planners read every profile, including the email of every account, public sign-ups too. It was flagged in Task 1 and deferred; the final review raised it to Important.
- **AHP upsert tested against a stand-in.** The Task 3 test for applying AHP weights checked a helper's refusal, not the real database upsert under RLS. The review marked it Important.
- **Tie order.** Laravel lists barangays with equal scores in the database's physical row order, which is not defined. Copying one captured order would have been brittle.
- **PHP rounding.** The first port of PHP's `round()` followed PHP 8.4 and failed 7 of the 162 rows. In each one the stored value is an exact decimal midpoint that a double stores just below .5. Only the PHP 8.3 algorithm (pre-rounding to 15 significant digits) gives the stored results, so the Laravel site's PHP runtime is evidently PHP 8.3. The epsilon helper from Record 4 was a different approximation.

**What we changed.**
- `/auth/callback` now resolves `next` against the site's own origin and falls back to the dashboard (`src/lib/safe-redirect.ts`, with tests for `/\evil.com`, `//evil.com` and others).
- Only the owner and admins read profiles now. The Report Archive gets names (never emails) from a staff-only `profile_names()` function. The SQL for the hosted database is in `supabase/pending-hosted.sql`, for the team to run in the Supabase SQL Editor; the AI was not allowed to change the hosted database.
- The PGlite test store now runs the same `INSERT ... ON CONFLICT` statement that PostgREST sends for the weight upsert, built from the production payload, under RLS: a planner's write succeeds and keeps the other columns, a viewer's hits the RLS error and no row changes.
- Ruling R8: tied scores are ordered by `zone_unit_id`, and the contract tests put ties in the same order on both sides before comparing.
- Every domain uses the PHP 8.3 `phpRound` in `src/lib/core/php.ts`.
- Two decisions stay with the team: deleting the unused first scoring port (`src/lib/suitability.ts` and its test) needs approval, and so does applying `pending-hosted.sql` to the hosted database.

---

## Blank template: copy for each ChatGPT (or other) record

| Field | Entry |
|---|---|
| Phase | (scaffolding / frontend / backend-database / debugging-refactoring) |
| AI tool | ChatGPT |
| Prompt | (the exact text you typed) |
| Purpose | (why you asked) |

**What the AI did.**

**Evaluation (correct / partially correct / incorrect, and why).**

**What we changed before using it.**
