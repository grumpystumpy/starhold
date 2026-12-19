import type {
  BuildingId,
  DefenseId,
  ResearchId,
  ShipId,
} from "@starhold/game";
import {
  GESTURE_PAINT_GRACE_MS,
  armGestureGrace,
  closestActionEl,
  readDefenseCount,
  readShipCount,
  root,
  session,
} from "./session";
import {
  doBuild,
  doBuildDefense,
  doGalaxyNav,
  doMarkEventsRead,
  doResearch,
  doUpgrade,
} from "./main-actions";
import { classifyGalaxySwipe } from "./galaxy-orbit";
import { collapseTips, positionTip, toggleTip } from "./ui/render-tooltips";
import { closeExactAmounts } from "./ui/exact-resources";

function dispatchArmedUpgrade(buildingId: BuildingId): void {
  session.suppressClickUntil = Date.now() + GESTURE_PAINT_GRACE_MS;
  void doUpgrade(buildingId);
}

function dispatchArmedShip(shipId: ShipId): void {
  session.suppressClickUntil = Date.now() + GESTURE_PAINT_GRACE_MS;
  void doBuild(shipId, readShipCount(shipId));
}

function dispatchArmedDefense(defenseId: DefenseId): void {
  session.suppressClickUntil = Date.now() + GESTURE_PAINT_GRACE_MS;
  void doBuildDefense(defenseId, readDefenseCount(defenseId));
}

export function dispatchArmedResearch(researchId: ResearchId): void {
  session.suppressClickUntil = Date.now() + GESTURE_PAINT_GRACE_MS;
  void doResearch(researchId);
}

function dispatchArmedEventRead(
  armed: { kind: "one"; id: string } | { kind: "all" },
): void {
  session.suppressClickUntil = Date.now() + GESTURE_PAINT_GRACE_MS;
  switch (armed.kind) {
    case "one":
      void doMarkEventsRead([armed.id]);
      return;
    case "all":
      void doMarkEventsRead();
      return;
    default: {
      const _exhaustive: never = armed;
      return _exhaustive;
    }
  }
}

export function bindPointerHandlers(): void {
  root.addEventListener(
    "pointerdown",
    (ev) => {
      session.pointersDown += 1;

      // Tap toggles tooltips on phones (hover is unreliable on touch).
      const tipEl = closestActionEl(ev.target, "[data-tip]");
      if (tipEl) {
        ev.preventDefault();
        ev.stopPropagation();
        closeExactAmounts(root);
        toggleTip(root, tipEl);
        session.suppressClickUntil = Date.now() + GESTURE_PAINT_GRACE_MS;
        session.armedUpgrade = null;
        session.armedShip = null;
        session.armedDefense = null;
        session.armedResearch = null;
        return;
      }
      collapseTips(root);

      const upgradeBtn = closestActionEl(ev.target, "[data-upgrade]");
      const shipBtn = closestActionEl(ev.target, "[data-ship]");
      const defenseBtn = closestActionEl(ev.target, "[data-defense]");
      const researchBtn = closestActionEl(ev.target, "[data-research]");
      const readAllBtn = closestActionEl(ev.target, "[data-event-read-all]");
      const readOneBtn = closestActionEl(ev.target, "[data-event-read]");
      if (
        upgradeBtn?.getAttribute("data-locked") === "1" ||
        upgradeBtn?.hasAttribute("disabled")
      ) {
        session.armedUpgrade = null;
      } else {
        session.armedUpgrade =
          (upgradeBtn?.getAttribute("data-upgrade") as BuildingId | null) ??
          null;
      }
      if (shipBtn?.getAttribute("data-locked") === "1") {
        session.armedShip = null;
      } else {
        session.armedShip =
          (shipBtn?.getAttribute("data-ship") as ShipId | null) ?? null;
      }
      if (defenseBtn?.getAttribute("data-locked") === "1") {
        session.armedDefense = null;
      } else {
        session.armedDefense =
          (defenseBtn?.getAttribute("data-defense") as DefenseId | null) ??
          null;
      }
      if (researchBtn?.getAttribute("data-locked") === "1") {
        session.armedResearch = null;
      } else {
        session.armedResearch =
          (researchBtn?.getAttribute("data-research") as ResearchId | null) ??
          null;
      }
      if (readAllBtn && !readAllBtn.hasAttribute("disabled")) {
        session.armedEventRead = { kind: "all" };
      } else {
        const readId = readOneBtn?.getAttribute("data-event-read");
        session.armedEventRead =
          readOneBtn && !readOneBtn.hasAttribute("disabled") && readId
            ? { kind: "one", id: readId }
            : null;
      }
    },
    true,
  );

  const endPointer = (ev: Event) => {
    if (
      session.pointersDown === 0 &&
      !session.armedUpgrade &&
      !session.armedShip &&
      !session.armedDefense &&
      !session.armedResearch &&
      !session.armedEventRead
    ) {
      return;
    }
    session.pointersDown = Math.max(0, session.pointersDown - 1);

    if (ev.type === "pointerup") {
      const upgradeId = session.armedUpgrade;
      const shipId = session.armedShip;
      const defenseId = session.armedDefense;
      const researchId = session.armedResearch;
      const eventRead = session.armedEventRead;
      session.armedUpgrade = null;
      session.armedShip = null;
      session.armedDefense = null;
      session.armedResearch = null;
      session.armedEventRead = null;
      if (upgradeId) {
        dispatchArmedUpgrade(upgradeId);
      } else if (shipId) {
        dispatchArmedShip(shipId);
      } else if (defenseId) {
        dispatchArmedDefense(defenseId);
      } else if (researchId) {
        dispatchArmedResearch(researchId);
      } else if (eventRead) {
        dispatchArmedEventRead(eventRead);
      }
    } else {
      session.armedUpgrade = null;
      session.armedShip = null;
      session.armedDefense = null;
      session.armedResearch = null;
      session.armedEventRead = null;
    }

    if (session.pointersDown === 0) {
      armGestureGrace();
    }
  };
  window.addEventListener("pointerup", endPointer, true);
  window.addEventListener("pointercancel", endPointer, true);
  window.addEventListener("blur", () => {
    session.pointersDown = 0;
    session.armedUpgrade = null;
    session.armedShip = null;
    session.armedDefense = null;
    session.armedResearch = null;
    session.armedEventRead = null;
    armGestureGrace();
  });

  // Desktop hover / keyboard focus — flip tip before CSS shows the bubble.
  // pointerover bubbles (pointerenter does not).
  root.addEventListener(
    "pointerover",
    (ev) => {
      const tipEl = closestActionEl(ev.target, "[data-tip]");
      if (!tipEl) return;
      const related = (ev as PointerEvent).relatedTarget;
      if (related instanceof Node && tipEl.contains(related)) return;
      positionTip(tipEl);
    },
    true,
  );
  root.addEventListener(
    "focusin",
    (ev) => {
      const tipEl = closestActionEl(ev.target, "[data-tip]");
      if (tipEl) positionTip(tipEl);
    },
    true,
  );

  bindGalaxySwipe();
}

interface GalaxySwipeGesture {
  id: number;
  x: number;
  y: number;
  pointerType: string;
  ignored: boolean;
  locked: "none" | "h" | "v";
}

function galaxySwipeIgnored(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return true;
  if (!target.closest("[data-testid='galaxy-panel']")) return true;
  if (
    target.closest(
      "input, textarea, select, a, [data-galaxy-jump-form], .galaxy-nearby-strip, .galaxy-action-sheet, .galaxy-favorites, .galaxy-slot-label, .galaxy-slot-climate",
    )
  ) {
    return true;
  }
  return false;
}

/** Phone swipe between systems. Taps, vertical scroll, and text stay put. */
function bindGalaxySwipe(): void {
  let gesture: GalaxySwipeGesture | null = null;

  root.addEventListener(
    "pointerdown",
    (ev) => {
      if (ev.pointerType !== "touch" && ev.pointerType !== "pen") return;
      gesture = {
        id: ev.pointerId,
        x: ev.clientX,
        y: ev.clientY,
        pointerType: ev.pointerType,
        ignored: galaxySwipeIgnored(ev.target),
        locked: "none",
      };
    },
    true,
  );

  window.addEventListener(
    "pointermove",
    (ev) => {
      if (!gesture || ev.pointerId !== gesture.id || gesture.ignored) return;
      if (gesture.locked === "v") return;
      const dx = ev.clientX - gesture.x;
      const dy = ev.clientY - gesture.y;
      if (gesture.locked === "none") {
        if (Math.abs(dy) > 12 && Math.abs(dy) >= Math.abs(dx)) {
          gesture.locked = "v";
          return;
        }
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) gesture.locked = "h";
      }
      if (gesture.locked === "h") ev.preventDefault();
    },
    { passive: false },
  );

  const endSwipe = (ev: PointerEvent) => {
    if (!gesture || ev.pointerId !== gesture.id) return;
    const dx = ev.clientX - gesture.x;
    const dy = ev.clientY - gesture.y;
    const pointerType = gesture.pointerType;
    const ignored = gesture.ignored;
    gesture = null;
    const decision = classifyGalaxySwipe({
      dx,
      dy,
      pointerType,
      ignoredTarget: ignored,
    });
    if (decision === "ignore") return;
    session.suppressClickUntil = Date.now() + GESTURE_PAINT_GRACE_MS;
    void doGalaxyNav(decision);
  };
  window.addEventListener("pointerup", endSwipe, true);
  window.addEventListener("pointercancel", () => {
    gesture = null;
  }, true);
}
