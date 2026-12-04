import { pushIntentsBetween, pushSnap, type PushSnap } from "@starhold/game";
import type { UniverseState } from "@starhold/game";
import { currentScope } from "./request-context.js";
import { deliverPushIntents, scheduleBackground } from "./push-deliver.js";

const baselines = new WeakMap<UniverseState, PushSnap>();

export function watchPush(universe: UniverseState): void {
  baselines.set(universe, pushSnap(universe));
}

export function dropPush(universe: UniverseState): void {
  baselines.delete(universe);
}

/** After a successful save. Failures stay inside the push sender. */
export function commitPush(universe: UniverseState, now = Date.now()): void {
  const before = baselines.get(universe);
  baselines.delete(universe);
  if (!before) return;
  const intents = pushIntentsBetween(universe, before, now);
  if (intents.length === 0) return;
  const db = currentScope()?.db;
  scheduleBackground(deliverPushIntents(intents, { db, now }));
}
