import {
  BUILDINGS,
  RESEARCH,
  SHIPS,
  type BuildingId,
  type Coordinates,
  type DefenseId,
  type FleetShips,
  type MissionType,
  type NextGoalSuggestion,
  type PlayerView,
  type ResearchId,
  type Resources,
  type ShipId,
} from "@starhold/game";

/** Session path hint so mines-first play still sees yard → scout → fleet mission. */
export function recommendedNext(view: PlayerView): string {
  const planet = view.planet;
  if (planet.kind === "moon") {
    const lunar = planet.buildings.lunarBase ?? 0;
    const sensor = planet.buildings.sensorArray ?? 0;
    const gate = planet.buildings.jumpGate ?? 0;
    if (lunar < 1) {
      return "Recommended next: raise the Lunar Habitat to expand moon fields.";
    }
    if (sensor < 1) {
      return "Recommended next: build a System Scanner to scan inbound fleets.";
    }
    if (gate < 1) {
      return "Recommended next: raise a Moon Bridge to hop fleets between moons.";
    }
    return "Recommended next: park fleets here, jump to another moon, or watch System Scanner contacts.";
  }
  if (planet.flags?.mini) {
    const siphon = planet.buildings.riftSiphon ?? 0;
    const vault = planet.buildings.echoVault ?? 0;
    const forge = planet.buildings.anomalyForge ?? 0;
    const beacon = planet.buildings.driftBeacon ?? 0;
    const yard = planet.buildings.shipyard ?? 0;
    if (siphon < 1) {
      return "Recommended next: raise a Rift Siphon to boost this mini's output.";
    }
    if (vault < 1) {
      return "Recommended next: raise a Data Archive for storage headroom.";
    }
    if (forge < 1) {
      return "Recommended next: raise an Anomaly Lab to speed ship builds here.";
    }
    if (beacon < 1) {
      return "Recommended next: raise a Fleet Command Post for +1 fleet slot and +1 expedition slot.";
    }
    if (yard < 1) {
      return "Recommended next: raise the Shipyard on this mini colony.";
    }
    return "Recommended next: defend this mini or use World Eaters carefully — rivals can capture or destroy it.";
  }
  const yard = planet.buildings.shipyard ?? 0;
  const lab = planet.buildings.researchLab ?? 0;
  const scouts = planet.ships.scout ?? 0;
  if (lab < 1) {
    return "Recommended next: raise the Research Lab, then start Power Discipline.";
  }
  if (yard < 1) {
    return "Recommended next: raise the Shipyard, then build a Recon Drone or Spy Satellite.";
  }
  if (scouts < 1 && (planet.ships.probe ?? 0) < 1 && !(planet.shipQueue?.length ?? 0)) {
    return "Recommended next: build a Recon Drone or Spy Satellite, then open Fleet.";
  }
  return "Recommended next: browse Galaxy, spy or raid a rival, or colonize an empty slot.";
}

/** True when the catalog hint names the same step as the optional next goal. */
export function recommendedNextRepeats(
  suggestion: NextGoalSuggestion | null | undefined,
  text: string,
): boolean {
  if (!suggestion) return false;
  if (text.includes(suggestion.title)) return true;
  const split = suggestion.id.indexOf(":");
  if (split < 0) return false;
  const kind = suggestion.id.slice(0, split);
  const key = suggestion.id.slice(split + 1);
  if (kind === "building") {
    const name = BUILDINGS[key as BuildingId]?.name;
    return Boolean(name && text.includes(name));
  }
  if (kind === "research") {
    const name = RESEARCH[key as ResearchId]?.name;
    return Boolean(name && text.includes(name));
  }
  if (kind === "ship") {
    const name = SHIPS[key as ShipId]?.name;
    return Boolean(name && text.includes(name));
  }
  return false;
}

export type UiHandlers = {
  onJoinDraft: (name: string) => void;
  onJoin: (name: string) => void;
  onUpgrade: (buildingId: BuildingId) => void;
  onBuildShip: (shipId: ShipId, count: number) => void;
  onBuildDefense: (defenseId: DefenseId, count: number) => void;
  onResearch: (researchId: ResearchId) => void;
  onSelectPlanet: (planetId: string) => void;
  onGalaxyNav: (dir: "prev" | "next") => void;
  onLaunchFleet: (opts: {
    mission: MissionType;
    ships: Partial<FleetShips>;
    targetPlanetId?: string;
    targetCoords?: Coordinates;
    asteroidId?: string;
    pirateBaseId?: string;
    cargo?: Partial<Resources>;
  }) => void;
  onRefresh: () => void;
  onDismissFlash: () => void;
};
