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

Revoke the key on Security to cut the bot off. A key cannot change password, email, payments, or delete the account.

## Tools

| Tool | What it returns |
| --- | --- |
| `get_state` | Compact snapshot: resources `r`, storage `s`, energy `e`, queues `q` with seconds left, own fleets `f`, unread alert count `msg`, threats `th`. Pass `since` with the last `etag` to get `{ unchanged: true, t, etag }`. |
| `get_options` | Affordable builds, research, ships, and defenses with cost `c` and seconds `sec`. Pass `all: true` to include locked or unaffordable rows. |
| `act` | Up to 10 actions: `build`, `research`, `ship`, `defense`, `fleet`, `cancel`. Each row is `{ i, ok }` or `{ i, ok: false, err }`. Same game functions as the web UI. |
| `get_reports` | Paged battle, spy, or expedition summaries (`kind`, `page`). |

Rate limit: 30 MCP calls per key per minute. A JSON-RPC batch counts each call in the batch. Every tool call is logged against the player. Action log rows older than 14 days are pruned on write.

## Example turn

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_state","arguments":{}}}
```

If the bot already has `etag` `abc123`:

```json
{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_state","arguments":{"since":"abc123"}}}
```

Then spend:

```json
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"act","arguments":{"actions":[{"a":"build","id":"metalMine"},{"a":"research","id":"energyTech"}]}}}
```

Cancel uses the queue item id from `get_state` (`q.b[].qid`).

## Fair play

Agent actions use `queueBuildingUpgrade`, `queueResearch`, `queueShipBuild`, `queueDefenseBuild`, `launchFleet`, and `cancelQueueItem`. They are never faster or stronger than a human click.
