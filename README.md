# Atherton Open Play

A mobile-first pickleball open-play manager for The Atherton Pickleball Club. The original supplied crest is included, with navy `#0B2E63`, white, pickleball yellow `#E8FF4D`, serif headings, and sans serif controls.

## Use

- The home page offers **For Organizers**, **For Members**, and **Live Demo**. The demo opens a local 24-player, two-court sample saved on the current device; its demo-only organizer PIN is **1234**.
- **For Organizers** is protected by one club-wide four-digit PIN configured as the Cloudflare Worker secret `ORGANIZER_PIN`. The same PIN unlocks organizer access across all sessions. Set it with `npx wrangler secret put ORGANIZER_PIN` for the deployed Worker; do not put the PIN in source code or `wrangler.jsonc`.
- **Start Session** lets organizers choose **Social Mix** or **Competitive**. Social Mix continues to use the existing rotation engine. Competitive opens its own King of the Court board, reserves both courts, and stores its queue and match history separately. Both session types use the same club check-in directory and organizer PIN. **Active Sessions** lists sessions that have not ended and opens the selected organizer dashboard. **Manage Members** opens the club roster. Admins can create and edit member records, retrieve each member's profile link and PIN, and control whether they appear during check-in. **For Members** opens immediate self-registration; members receive a private profile link and six-digit PIN to update their display name and photo.
- Save the session URL. Organizer devices use the shared club PIN; **Player QR code** shares a session-specific read-only URL. Players do not need to sign in.
- Shared sessions poll the server every 2.5 seconds. The board caches its last received state and visibly reports a lost connection. Organizer changes are blocked while disconnected.
- Check in existing club members from the roster or add drop-in names as free text. Member IDs are stored with session participation; drop-ins remain session-only. Skill level is optional. In Competitive, organizers can link two waiting players into a persistent partnership; links remain until an organizer unlinks them. Waiting players can take a break without losing match history.
- End games with optional scores. Use **End both games**, then **Fill all open courts** for batch assignment. Use a single court's **Start game** for staggered games. Swapping players keeps the existing clock running.
- Settings include club name, session title, logo upload, primary/accent hex colors, court names, low-ratio scoring, organizer access locking, demo loading, simulated rounds, and session reset.
- The Social Mix player board offers courtside QR mode, full screen, live clocks, lineups, waits, games played, and unique players met. The fairness page shows partner and opponent matrices. History supports CSV export. Competitive uses a separate board and two-court synchronized King of the Court progression: both opening games must finish before winners advance, the Championship winner defends, the Challenge winner becomes the challenger, and both losing teams return to the queue. Competitive scores are captured numerically; DUPR export is not part of this first iteration.

## Pacing and fair rotation

The organizer can toggle a 13-minute game cap in Settings. It turns on automatically at 22 active players. With the cap off, clocks show elapsed play time. With the cap on, at three minutes remaining an amber warning appears; at zero the court turns red and calls for rotation regardless of score. A chime can be enabled. An organizer ends the game; timeout does not silently clear a court. Clocks persist as absolute timestamps and survive reloads.

At nine or more active players per court, games end at 11, sudden death applies at 10–10, and clock pausing is blocked. Below that ratio, win-by-two can be enabled. Paused players are excluded from the ratio and wait protection.

Wait protection counts **paired rounds**, not every individual court finish: one round comprises two court starts, whether started together or separately. At 24 active players, eight play per round and everyone can play once every three rounds. Active check-in is capped at 12 players per court because a tighter ceiling is infeasible above that capacity. A returning player needs an available active slot.

The planner prioritizes fewest rotation-adjusted games and longest wait. It locks due players and the four oldest waits into a 12-player candidate pool, exhaustively scores four-player groups and all three team splits, then finds the lowest combined disjoint two-court assignment. Repeat partners cost 100 per encounter; repeat opponents cost 35. Each minute waited and missed round contributes a 50-point priority bonus. Shuffle changes tie-breaking while preserving priority.

Actual GP counts completed games. Late arrivals start at zero GP and receive separate rotation credit so they can join the current cycle without displacing every established player; returning players receive credit for time spent on break. Their real played-game totals are never inflated. Manual swaps, breaks, and irregular early finishes may change preview lineups. Up Next is recalculated after every change.

## Data and security

Live state, clock timestamps, history, branding, and counters are stored in D1; the local demo uses localStorage. Public session IDs are random UUIDs. Public responses contain only board data. Server-side mutations require a random club-wide bearer token, which is stored hashed on the server and in sessionStorage on the organizer device. Tokens expire after 12 hours and can be revoked by locking organizer access. The four-digit club PIN is read from the Worker secret `ORGANIZER_PIN`; login attempts are limited to eight per 15 minutes. Revisions prevent concurrent edits from overwriting one another. All SQL is parameterized. Uploaded logos are restricted to bounded PNG, JPG, or WebP data URLs.

The public player link intentionally reveals player display names and session stats to anyone with that link. Avoid using sensitive personal information as display names.

## Develop and validate

Node 22.13+ is required. Keep the Sites/Vinext build integration and `.openai/hosting.json` identity intact.

```sh
npm ci
npm run dev -- --port 5173 --hostname 127.0.0.1
node node_modules/typescript/bin/tsc --noEmit
node --experimental-strip-types scripts/test-engine.mjs
node --experimental-strip-types scripts/test-competitive.mjs
npm run build
```

Generate schema migrations with `npm run db:generate`. Use the Sites build and publication workflow to apply hosted migrations. Local D1 is separate; apply `drizzle/0000_remarkable_roxanne_simpson.sql` using Wrangler with the generated `dist/server/wrangler.json` and `.wrangler/state` persistence directory.

Validation covers 90 paired rounds, game-count balance, the two-round ceiling, unique assignments, due-player priority, history penalties, scoring, timers, capacity, swaps, and input validation. An additional 180 uneven single-court turnovers and a QR encode/decode round trip were checked during implementation. Live API checks cover anonymous read, anonymous session creation, incorrect PIN rejection, unauthorized mutation rejection, optimistic concurrency, and no credential leakage in public responses. Browser QA covered desktop, tablet, 390px and 320px mobile layouts, score entry, read-only controls, warnings, timeout, and courtside QR mode.

QR generation uses the MIT-licensed qrcode-generator by Kazuhiko Arase, adapted from its UMD distribution into an ES module. License attribution is retained in `lib/qr-generator.js`.

## Project structure

- `app/` — application pages, session API routes, and global styles.
- `components/` — organizer and player board UI, forms, standings, and reusable controls.
- `lib/` — Social Mix queue engine, isolated `lib/competitive/` King of the Court engine, matchmaking modes, player profiles, QR generation, and API helpers.
- `db/` and `drizzle/` — database schema and schema migrations; no live database records are included.
- `public/` — club logos, favicon, and the approved Easter egg photo asset.
- `scripts/` — development/build helpers and queue behavior checks.
- `worker/` — Worker entry point for the Sites/Vinext application.
- `vendor/` — vendored styling assets and their license notices.
- `package.json` and `package-lock.json` — dependency declarations and reproducible npm install lockfile.
- `.openai/hosting.json`, `vite.config.ts`, `tsconfig.json`, and `drizzle.config.ts` — Site, build, TypeScript, and schema configuration.


## Member roster migration

Apply the outstanding D1 migrations through the Sites publication workflow before deploying this version, including `drizzle/0004_competitive_sessions.sql`. Competitive sessions require this table for their independent state and revision history. Member profile PINs are retained so organizers can retrieve and share them from the management page. The profile link alone does not grant access; the six-digit PIN is required.
