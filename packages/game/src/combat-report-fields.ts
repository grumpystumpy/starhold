import type { CombatReport, ResearchLevels } from "./types.js";

export type CombatTechLevels = NonNullable<CombatReport["techSnapshot"]>["attacker"];

/** Weapons, armor and shield levels a side actually fought with. */
export function combatTechLevels(
  research: Partial<ResearchLevels> | undefined,
): CombatTechLevels {
  const level = (value: number | undefined) =>
    typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  return {
    weapons: level(research?.weaponsTech),
    armour: level(research?.armourTech),
    shielding: level(research?.shieldingTech),
  };
}

export function combatTechSnapshot(
  attacker: Partial<ResearchLevels> | undefined,
  defender: Partial<ResearchLevels> | undefined,
): NonNullable<CombatReport["techSnapshot"]> {
  return {
    attacker: combatTechLevels(attacker),
    defender: combatTechLevels(defender),
  };
}

/** Trimmed planet or base name, or undefined when there is none to store. */
export function combatTargetName(name: string | undefined | null): string | undefined {
  const trimmed = typeof name === "string" ? name.trim() : "";
  return trimmed ? trimmed.slice(0, 80) : undefined;
}
