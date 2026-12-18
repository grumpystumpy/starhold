import { session } from "../session";

let pendingTarget: string | null = null;
let highlightTimeout: ReturnType<typeof setTimeout> | null = null;

export function setOnboardingPendingTarget(target: string | null): void {
  pendingTarget = target;
}

export function clearOnboardingHighlight(): void {
  if (highlightTimeout) clearTimeout(highlightTimeout);
  highlightTimeout = null;
  if (typeof document === "undefined") return;
  document.querySelectorAll(".onboarding-jump-highlight").forEach((el) => {
    el.classList.remove("onboarding-jump-highlight");
  });
}

export function applyOnboardingHighlight(root: ParentNode): void {
  if (!pendingTarget) return;
  const selector = `[data-building-id="${pendingTarget.replace(/"/g, '\\"')}"]`;
  const row = root.querySelector<HTMLElement>(selector);
  if (!row) {
    pendingTarget = null;
    return;
  }
  clearOnboardingHighlight();
  row.classList.add("onboarding-jump-highlight");
  if (typeof window !== "undefined" && typeof row.scrollIntoView === "function") {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollIntoView({
      block: "start",
      behavior: reduced ? "auto" : "smooth",
    });
  }
  pendingTarget = null;
  if (typeof window !== "undefined") {
    highlightTimeout = setTimeout(() => {
      row.classList.remove("onboarding-jump-highlight");
      highlightTimeout = null;
    }, 3500);
  }
}

export function resetScrollOnPageChange(): void {
  const app = document.querySelector("#app");
  if (app instanceof HTMLElement) app.scrollTop = 0;
  if (typeof window.scrollTo === "function") window.scrollTo(0, 0);
}
