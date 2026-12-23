import type { LogisticsPlan } from "@starhold/game";
import { fleetLogisticsRequest } from "./api";
import {
  clearFlash,
  root,
  schedulePaint,
  session,
  setFlash,
} from "./session";
import { settleMutation } from "./recover-action";
import {
  clearLogisticsPreview,
  logisticsDraft,
  logisticsPreview,
  readLogisticsForm,
  setLogisticsPreview,
  setLogisticsResultNote,
} from "./ui/logistics-panel";

function requestBody() {
  const draft = logisticsDraft();
  if (draft.mode === "gather") {
    return {
      mode: "gather" as const,
      destPlanetId: draft.destPlanetId,
      sourcePlanetIds: draft.sourcePlanetIds.filter((id) => id !== draft.destPlanetId),
    };
  }
  return {
    mode: "spread" as const,
    sourcePlanetId: draft.sourcePlanetId,
    splitEvenly: draft.splitEvenly,
    destinations: draft.destPlanetIds
      .filter((id) => id !== draft.sourcePlanetId)
      .map((planetId) => ({
        planetId,
        metal: Number(draft.amounts[planetId]?.metal || 0),
        crystal: Number(draft.amounts[planetId]?.crystal || 0),
        deuterium: Number(draft.amounts[planetId]?.deuterium || 0),
      })),
  };
}

export async function doPreviewLogistics(): Promise<void> {
  if (!session.view) return;
  if (session.busy) {
    setFlash("error", "Still applying the last action — try again in a moment.");
    schedulePaint();
    return;
  }
  readLogisticsForm(root);
  session.busy = true;
  clearFlash();
  setLogisticsResultNote(null);
  schedulePaint();
  try {
    const result = await fleetLogisticsRequest(session.view.player.id, {
      ...requestBody(),
      preview: true,
    });
    if ("preview" in result && result.preview) {
      setLogisticsPreview(result.plan, null);
      setFlash("notice", "Preview ready. Confirm to launch.");
    } else {
      setLogisticsPreview(null, "Preview failed.");
    }
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Preview failed.",
      applied: () => false,
      successNotice: () => "Preview ready. Confirm to launch.",
    });
    const message = session.error ?? "Preview failed.";
    setLogisticsPreview(null, message);
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doConfirmLogistics(): Promise<void> {
  if (!session.view) return;
  const plan = logisticsPreview();
  if (!plan) {
    setFlash("error", "Preview the plan before confirming.");
    schedulePaint();
    return;
  }
  if (session.busy) {
    setFlash("error", "Still applying the last action — try again in a moment.");
    schedulePaint();
    return;
  }
  readLogisticsForm(root);
  session.busy = true;
  clearFlash();
  schedulePaint();
  const before = new Set(session.view.fleets.map((fleet) => fleet.id));
  try {
    const result = await fleetLogisticsRequest(session.view.player.id, {
      ...requestBody(),
      preview: false,
      planKey: plan.planKey,
    });
    if ("stale" in result && result.stale) {
      setLogisticsPreview(result.plan, null);
      setFlash("error", result.error);
      return;
    }
    if ("player" in result) {
      session.view = result;
      const launched = result.logistics?.launched ?? 0;
      const note = `Launched ${launched} transport${launched === 1 ? "" : "s"}.`;
      setLogisticsResultNote(note);
      clearLogisticsPreview();
      setFlash("notice", note);
    }
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Logistics launch failed.",
      applied: (view) => view.fleets.some((fleet) => !before.has(fleet.id)),
      successNotice: () => "Logistics transports launched.",
    });
    if (!session.error) {
      clearLogisticsPreview();
      setLogisticsResultNote("Logistics transports launched.");
    }
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export function logisticsPlanForTests(): LogisticsPlan | null {
  return logisticsPreview();
}
