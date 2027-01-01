/**
 * Local production-build check: play through /mcp with only an agent key.
 *
 *   STARHOLD_WEB=http://127.0.0.1:8787 node scripts/agent-connector-e2e.mjs
 */
const WEB = process.env.STARHOLD_WEB ?? "http://127.0.0.1:8787";

function cookieFrom(res) {
  return (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

let lastCallAt = 0;

async function mcp(key, name, args, id) {
  const gap = 2100 - (Date.now() - lastCallAt);
  if (gap > 0) await wait(gap);
  lastCallAt = Date.now();
  const res = await fetch(`${WEB}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const body = await res.json();
  if (res.status === 429) {
    await wait(61_000);
    return mcp(key, name, args, id);
  }
  const text = body.result?.content?.[0]?.text ?? "{}";
  const payload = JSON.parse(text);
  console.log(name, JSON.stringify(payload).slice(0, 500));
  return { status: res.status, payload };
}

async function act(key, actions, id) {
  return mcp(key, "act", { actions }, id);
}

async function wait(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function snapshot(key, id) {
  return (
    await mcp(
      key,
      "get_state",
      { include: ["planets", "research", "highscores", "galaxy", "fleets"] },
      id,
    )
  ).payload;
}

async function waitUntil(key, pred, label, ms = 90_000) {
  const start = Date.now();
  let state = await snapshot(key, 100);
  while (!pred(state) && Date.now() - start < ms) {
    await wait(2100);
    state = await snapshot(key, 101);
  }
  if (!pred(state)) throw new Error(`timeout waiting for ${label}`);
  return state;
}

async function ensureBuilding(key, planetId, buildingId, level) {
  for (;;) {
    const state = await snapshot(key, 110);
    const planet = (state.planets ?? []).find((row) => row.id === planetId);
    const have = planet?.b?.[buildingId] ?? 0;
    if (have >= level) return state;
    const queued = (planet?.q?.b ?? []).some((row) => row.id === buildingId);
    if (!queued) {
      const result = await act(key, [{ a: "build", id: buildingId, planet: planetId }], 111);
      if (!result.payload.results?.[0]?.ok) {
        await wait(2100);
      }
    } else {
      await wait(2100);
    }
  }
}

async function ensureResearch(key, planetId, researchId, level) {
  for (;;) {
    const state = await snapshot(key, 120);
    const have = state.research?.lv?.[researchId] ?? 0;
    if (have >= level) return state;
    const queued = (state.research?.q ?? []).some((row) => row.id === researchId);
    if (!queued) {
      const result = await act(
        key,
        [{ a: "research", id: researchId, planet: planetId }],
        121,
      );
      if (!result.payload.results?.[0]?.ok) {
        const err = result.payload.results?.[0]?.err ?? "";
        if (String(err).includes("Not enough resources")) {
          await waitUntil(
            key,
            (state) => (state.r?.d ?? 0) >= 400,
            "deuterium for research",
            180_000,
          );
        } else {
          await wait(2100);
        }
      }
    } else {
      await wait(2100);
    }
  }
}

async function main() {
  const stamp = Date.now().toString(36);
  const email = `agent-e2e-${stamp}@example.com`;
  const signup = await fetch(`${WEB}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "starhold-agent-e2e" }),
  });
  if (signup.status !== 200) {
    throw new Error(`signup ${signup.status} ${await signup.text()}`);
  }
  const cookie = cookieFrom(signup);
  const join = await fetch(`${WEB}/api/auth/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ name: `E2E${stamp.slice(-6)}` }),
  });
  if (join.status !== 200) {
    throw new Error(`join ${join.status} ${await join.text()}`);
  }
  const view = await join.json();
  const grant = await fetch(`${WEB}/api/e2e/grant`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({
      playerId: view.player.id,
      buildings: { aiConclave: 15 },
    }),
  });
  if (grant.status !== 200) {
    throw new Error(
      `conclave grant ${grant.status} ${await grant.text()} (the server needs STARHOLD_E2E=1)`,
    );
  }
  const created = await fetch(`${WEB}/api/account/agent-keys`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ label: "e2e" }),
  });
  if (created.status !== 200) {
    throw new Error(`key ${created.status} ${await created.text()}`);
  }
  const { key } = await created.json();
  console.log("commander", view.player.id, "home", view.planet.id, view.planet.coords);

  const listed = await fetch(`${WEB}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  const tools = await listed.json();
  console.log(
    "tools",
    (tools.result?.tools ?? []).map((tool) => tool.name).join(","),
  );

  const homeId = view.planet.id;
  await ensureBuilding(key, homeId, "metalMine", 4);
  await ensureBuilding(key, homeId, "crystalMine", 4);
  await ensureBuilding(key, homeId, "solarPlant", 6);
  await ensureBuilding(key, homeId, "deutSynth", 4);
  await ensureBuilding(key, homeId, "researchLab", 3);
  await ensureResearch(key, homeId, "energyTech", 1);
  await ensureResearch(key, homeId, "combustionDrive", 3);
  await ensureResearch(key, homeId, "espionageTech", 4);
  // B7-227: one extra world needs Stellar Cartography 3 (1 + floor(level/3)).
  await ensureResearch(key, homeId, "astrophysics", 3);
  await ensureBuilding(key, homeId, "shipyard", 2);
  await waitUntil(
    key,
    (state) => {
      const home = (state.planets ?? []).find((row) => row.id === homeId);
      return (home?.sh?.colonyShip ?? 0) >= 1;
    },
    "colony ship queued or built",
    5_000,
  ).catch(async () => {
    for (;;) {
      const state = await snapshot(key, 130);
      const home = (state.planets ?? []).find((row) => row.id === homeId);
      if ((home?.sh?.colonyShip ?? 0) >= 1) return state;
      const queued = (home?.q?.s ?? []).some((row) => row.id === "colonyShip");
      if (!queued) {
        const result = await act(
          key,
          [{ a: "ship", id: "colonyShip", n: 1, planet: homeId }],
          131,
        );
        if (!result.payload.results?.[0]?.ok) await wait(2100);
      } else {
        await wait(2100);
      }
    }
  });

  let state = await snapshot(key, 140);
  const empty = (state.galaxy?.slots ?? []).find((slot) => !slot.planetId);
  if (!empty) throw new Error("no empty slot in home system");
  console.log(
    "colonize",
    (
      await act(
        key,
        [
          {
            a: "fleet",
            mission: "colonize",
            ships: { colonyShip: 1 },
            originPlanetId: homeId,
            targetCoords: empty.coords,
          },
        ],
        141,
      )
    ).payload,
  );
  state = await waitUntil(
    key,
    (row) => (row.planets?.length ?? 0) >= 2,
    "second planet",
    120_000,
  );

  const colony = (state.planets ?? []).find((row) => !row.home);
  if (!colony) throw new Error("colony missing");
  console.log(
    "select+build",
    (
      await act(
        key,
        [
          { a: "selectPlanet", planet: colony.id },
          { a: "build", id: "solarPlant", planet: colony.id },
        ],
        150,
      )
    ).payload,
  );

  const detail = await snapshot(key, 160);
  console.log(
    "detail",
    JSON.stringify({
      points: detail.highscores?.points,
      rank: detail.highscores?.rank,
      research: detail.research?.lv,
      planets: (detail.planets ?? []).map((row) => ({
        id: row.id,
        ships: row.sh,
        buildings: row.b,
        energy: row.e,
      })),
      galaxySlots: detail.galaxy?.slots?.length,
    }),
  );

  const universe = (await mcp(key, "get_view", { section: "universe" }, 170)).payload;
  console.log("universe commanders", universe.players?.length);

  const origin = (detail.planets ?? []).find((row) => row.home) ?? detail.planets?.[0];
  console.log(
    "deploy fleet",
    (
      await act(
        key,
        [
          {
            a: "fleet",
            mission: "deploy",
            ships: { colonyShip: 0 },
            originPlanetId: origin.id,
            targetPlanetId: colony.id,
            targetCoords: colony.c,
          },
        ],
        180,
      )
    ).payload,
  );

  await act(key, [{ a: "selectPlanet", planet: homeId }], 181);
  for (;;) {
    const state = await snapshot(key, 182);
    const home = (state.planets ?? []).find((row) => row.id === homeId);
    if ((home?.sh?.scout ?? 0) >= 1) break;
    const queued = (home?.q?.s ?? []).some((row) => row.id === "scout");
    if (!queued) {
      await act(key, [{ a: "ship", id: "scout", n: 1, planet: homeId }], 183);
    } else {
      await wait(2100);
    }
  }
  console.log(
    "non-attack fleet",
    (
      await act(
        key,
        [
          {
            a: "fleet",
            mission: "transport",
            ships: { scout: 1 },
            cargo: { metal: 10, crystal: 0, deuterium: 0 },
            originPlanetId: homeId,
            targetPlanetId: colony.id,
            targetCoords: colony.c,
          },
        ],
        184,
      )
    ).payload,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
