let override: boolean | null = null;

export function setReducedMotionForTests(next: boolean | null): void {
  override = next;
}

/** Device preference. Tests can pin it; a missing matchMedia stays on motion. */
export function prefersReducedMotion(): boolean {
  if (override != null) return override;
  if (typeof matchMedia !== "function") return false;
  try {
    return matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}
