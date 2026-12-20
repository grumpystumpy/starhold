# Repository map

Read this before searching the tree. Live host: Cloudflare Workers free plan + D1 at https://starhold.stumpysgarage.workers.dev. Deploy is `main` only, and only with Micah's approval.

## Game rules

| Path | What |
|------|------|
| `packages/game/src/data/tuning.ts` | Every tunable number, including tick budgets, poll intervals, the 5-minute highscore cache, and 14-day mail retention |
| `packages/game/src/catalog.ts` | Re-exports those numbers plus buildings, ships, and research |
| `packages/game/src/world.ts` | Public game API. Server and tests import from here |
| `packages/game/src/world-seed.ts` | Resumable universe bootstrap. A Workers slice stops at `WORKERS_SEED_SLICE_MS` |
| `packages/game/src/world-arrival.ts` | `advanceUniverse` |
| `packages/game/src/world-view.ts` | `playerView`. Page polls pass `include` so heavy slices stay off |
| `packages/game/src/world-poll.ts` | Which page needs galaxy, messages, highscores, roster, shop, or alliances |
| `packages/game/src/types.ts` | `UniverseState`, `PlayerView` |
| `docs/design/<system>.md` | Contract for the system you are changing |

## API and D1

| Path | What |
|------|------|
| `apps/server/src/app.ts` | Hono routes. `GET /api/state?page=` is the core poll; `page=galaxy`, `messages`, `highscore`, or `alliances` adds that slice. ETag via `state-response.ts` |
| `apps/server/src/auth-routes.ts` | Signup, login, session |
| `apps/server/src/row-store.ts` | D1 `save_*` rows. Highscore board in `save_highscores`, refreshed on a stale highscore-page read. Message retention runs on writes |
| `apps/server/src/store.ts` | Memory store for local/CI, D1 when the Worker binds it |
| `worker/index.ts` | Worker entry. Request tick budget, D1, and the NPC/fleet crons |
| `wrangler.toml` | Worker name, assets, D1. Observability is off |
| `migrations/` | Additive D1 SQL |

## Client

| Path | What |
|------|------|
| `apps/web/src/main.ts` | Boot and `window.starhold` |
| `apps/web/src/main-actions-session.ts` | Join, poll, refresh |
| `apps/web/src/poll-cadence.ts` | 90s when idle, 30s when something is due, 50ms while `seedPending` |
| `apps/web/src/api.ts` | HTTP client. Sends `page` and merges omitted slices |
| `apps/web/src/ui/` | Pages and rendering |

## Tests

| Path | What |
|------|------|
| `packages/game/src/*.test.ts` | Rules. `free-tier-seed.test.ts` checks the seed time box |
| `apps/server/src/*.test.ts` | HTTP and D1. `message-retention.test.ts`, `row-store.test.ts`, `state-response.test.ts` |
| `apps/web/src/**/*.test.ts` | UI and `poll-cadence.test.ts` |
| `scripts/smoke-ui.mjs` | CI Playwright against the Node server |
| `npm run cf:dev` | `wrangler dev --local` |

`npm test` runs the workspace suites. Do not add GitHub CI jobs for a single change.
