# Starhold agent connector

A logged-in commander can mint an API key on Security and point a Grok Bot (or any MCP client) at `/mcp`. The bot plays that commander with compact tools. Keys never reuse the session cookie.

## Add it to Grok Bot

1. Sign in to Starhold and open **Security**.
2. Create an agent key. Copy the plaintext once (`shk_…`). Starhold stores only a hash.
3. In Grok Bot, add a remote MCP server:
   - URL: `https://thestarhold.com/mcp` (local: `http://127.0.0.1:8787/mcp`)
   - Transport: Streamable HTTP
   - Header: `Authorization: Bearer <your shk_ key>`
4. The server speaks JSON-RPC: `initialize`, `tools/list`, `tools/call`.

Revoke the key on Security to cut the bot off. A key cannot change password, email, sessions, recovery codes, OAuth links, agent keys, admin routes, or delete the account. Those routes answer 403 when the caller presents an agent key.

## Tools

| Tool | What it returns |
| --- | --- |
| `get_state` | Compact snapshot: resources `r`, storage `s`, energy `e`, queues `q` with seconds left, own fleets `f`, unread alert count `msg`, threats `th`. Pass `since` with the last `etag` to get `{ unchanged: true, t, etag }`. Pass `include` with any of `planets`, `research`, `fleets`, `galaxy`, `highscores`, `messages`, `alliance`, `market`, `goals`, `officers` to add those sections. Each `planets` row includes hourly production `pr`. `galaxy` and `system` pick the system view. |
| `get_view` | One extra read: `section` is `universe`, `mail`, `friends`, `blocks`, `market`, `alliance`, `allianceList`, `allianceChat`, `allianceIntel`, `allianceMarkers`, `allianceMail`, `highscores`, `classCatalog`, `lobby`, `me`, `pushConfig`, or `pushPending`. |
| `get_options` | Affordable builds, research, ships, and defenses with cost `c` and seconds `sec`. Pass `planet` or `planetId` to price a colony. Pass `all: true` to include locked or unaffordable rows. |
| `act` | Up to 10 actions. Each row is `{ i, ok }` or `{ i, ok: false, err }`. Optional `planet` targets that body. Same game functions as the web UI, including `selectPlanet`, `rename`, `reorder`, every fleet mission, `logistics` (Gather/Spread preview and confirm), `recall`, `preset`, `maxExpeditions`, `scan`, claims, market, merchant, salvage, officers, skills, vacation, mail, alliance, friends, and blocks. A logistics preview returns `plan` and launches nothing. Confirm with the matching `planKey` launches; a stale key returns the new `plan` and launches nothing. |
| `get_reports` | Paged battle, spy, or expedition summaries (`kind`, `page`). |

Default `get_state` stays compact. Detail is opt-in so a quiet poll stays small. On a 4-planet save, compact `get_state` was 266 bytes, opt-in sections on `get_state` were 14316 bytes, and the same sections as separate tools summed to 14213 bytes. The connector keeps opt-in sections: one call, same compact default, and a 103-byte gap versus ten extra tools.

Rate limit: 30 MCP calls per key per minute. A JSON-RPC batch counts each call in the batch. Every tool call is logged against the player. Action log rows older than 14 days are pruned on write.

## Gate

Creating a key requires AI Conclave level 15 on any planet that commander owns, including a mini. The field is `buildings.aiConclave` (missing means 0). There is no extra save field. `GET /api/account/agent-keys` includes `available`. A locked commander with no live key gets an empty list and Security renders no Agent keys block. A locked commander who already has a live key sees that key and Revoke only. `POST /api/account/agent-keys` then returns 403 `Agent keys are not available.` and writes nothing. A client body cannot turn the gate on. Revoke still works, and `/mcp` still accepts a key that was minted before the building dropped below 15. The check is `ownsConclaveConnector` in `apps/server/src/agent-conclave-gate.ts`, called from `apps/server/src/agent-routes.ts` through `withUniverseRead`.

The route map lives in `apps/server/src/agent-parity.ts`. A test fails when a registered player route is missing from that map and is not on the exclusion list.

## Example turn

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_state","arguments":{}}}
```

If the bot already has `etag` `abc123`:

```json
{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_state","arguments":{"since":"abc123"}}}
```

Read every colony, then switch and build:

```json
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_state","arguments":{"include":["planets","research","highscores"]}}}
```

```json
{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"act","arguments":{"actions":[{"a":"selectPlanet","planet":"plnt_colony"},{"a":"build","id":"solarPlant","planet":"plnt_colony"}]}}}
```

Preview Gather, then confirm with the returned `planKey`:

```json
{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"act","arguments":{"actions":[{"a":"logistics","mode":"gather","preview":true,"destPlanetId":"plnt_colony","sourcePlanetIds":["plnt_home"]}]}}}
```

```json
{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"act","arguments":{"actions":[{"a":"logistics","mode":"gather","preview":false,"planKey":"<planKey from preview>","destPlanetId":"plnt_colony","sourcePlanetIds":["plnt_home"]}]}}}
```

Then spend on the active planet:

```json
{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"act","arguments":{"actions":[{"a":"build","id":"metalMine"},{"a":"research","id":"energyTech"}]}}}
```

Research (B7-186) always starts on the active planet and pays from that planet, with the same rule as the web UI. Omit the planet, or pass a planet field that equals the active planet. If `planet`, `planetId`, `paidFromPlanetId`, or `researchPayFromId` names a different planet, the action fails with `Research pays from the active planet. Select the planet before starting research.` and spends nothing. A planet the commander does not own fails with `You do not own that planet.` To research on another planet, send `selectPlanet` first, for example in the same batch:

```json
{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"act","arguments":{"actions":[{"a":"selectPlanet","planet":"plnt_colony"},{"a":"research","id":"energyTech"}]}}}
```

Cancel uses the queue item id from `get_state` (`q.b[].qid`).

## Fair play

Agent actions call the same functions as the matching web routes, including `queueBuildingUpgrade`, `queueResearch`, `queueShipBuild`, `queueDefenseBuild`, `launchFleet`, `planFleetLogistics`, `launchFleetLogistics`, `cancelQueueItem`, `setActivePlanet`, and the claim, market, alliance, and mail helpers. They are never faster or stronger than a human click.
