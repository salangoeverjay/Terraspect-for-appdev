# AI-Assisted Development Documentation

**Project:** TerraSpec, a land-use suitability decision support system for Panabo City
**AI tools used:** Claude Code (Anthropic) and ChatGPT (OpenAI)

How to read these records:

- **Prompt** is the team's exact words to the AI.
- Where one prompt led to several separate pieces of work, the record names the sub-task Claude Code carried out under that prompt, and says so.
- Records 1–4 come from building this Next.js + Supabase version (December 2026).
- Records 5–8 come from building the original TerraSpec capstone in Laravel. That code was ported into this repository.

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
