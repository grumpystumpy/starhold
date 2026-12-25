import type { InboxKind } from "./render-messages";

/** One hundred cards per page, matching the messages list. */
export const MESSAGE_PAGE_SIZE = 100;

export type MessageSection = "fleet" | "comms" | "economy" | "system" | "starred";

export type MessageSub =
  | "spy"
  | "combat"
  | "expeditions"
  | "transport"
  | "other"
  | "mail"
  | "rivals"
  | "friends"
  | "alliance"
  | "market"
  | "production"
  | "alerts"
  | "events"
  | "notices";

export const MESSAGE_SECTIONS: readonly MessageSection[] = [
  "fleet",
  "comms",
  "economy",
  "system",
  "starred",
];

export const SECTION_SUBS: Record<Exclude<MessageSection, "starred">, readonly MessageSub[]> = {
  fleet: ["spy", "combat", "expeditions", "transport", "other"],
  comms: ["mail", "rivals", "friends", "alliance"],
  economy: ["market", "production"],
  system: ["alerts", "events", "notices"],
};

const SUB_LABEL: Record<MessageSub, string> = {
  spy: "Spy",
  combat: "Combat",
  expeditions: "Expeditions",
  transport: "Transport",
  other: "Other",
  mail: "Mail",
  rivals: "Rivals",
  friends: "Friends",
  alliance: "Alliance",
  market: "Market",
  production: "Production",
  alerts: "Alerts",
  events: "Events",
  notices: "Notices",
};

const SECTION_LABEL: Record<MessageSection, string> = {
  fleet: "Fleet",
  comms: "Comms",
  economy: "Economy",
  system: "System",
  starred: "Starred",
};

export function sectionLabel(section: MessageSection): string {
  return SECTION_LABEL[section];
}

export function subLabel(sub: MessageSub): string {
  return SUB_LABEL[sub];
}

export function isMessageSection(value: string | null): value is MessageSection {
  return value != null && (MESSAGE_SECTIONS as readonly string[]).includes(value);
}

export function isMessageSub(value: string | null): value is MessageSub {
  return value != null && value in SUB_LABEL;
}

export function firstSub(section: MessageSection): MessageSub | null {
  if (section === "starred") return null;
  return SECTION_SUBS[section][0] ?? null;
}

export function sectionForSub(sub: MessageSub): MessageSection {
  for (const section of MESSAGE_SECTIONS) {
    if (section === "starred") continue;
    if ((SECTION_SUBS[section] as readonly string[]).includes(sub)) return section;
  }
  return "system";
}

/**
 * Every inbox kind lands in exactly one sub-tab.
 * A fleet-return titled "Market refund" is the market notice written by the
 * trade book. Every other fleet return is Fleet → Other.
 */
export function placementForKind(
  kind: InboxKind,
  title?: string,
): { section: Exclude<MessageSection, "starred">; sub: MessageSub } {
  switch (kind) {
    case "spy":
      return { section: "fleet", sub: "spy" };
    case "combat":
      return { section: "fleet", sub: "combat" };
    case "expedition":
      return { section: "fleet", sub: "expeditions" };
    case "delivery":
      return { section: "fleet", sub: "transport" };
    case "fleetReturn":
      if ((title ?? "").trim().toLowerCase() === "market refund") {
        return { section: "economy", sub: "market" };
      }
      return { section: "fleet", sub: "other" };
    case "buildComplete":
      return { section: "economy", sub: "production" };
    case "raidAlert":
      return { section: "system", sub: "alerts" };
    case "miniNearby":
      return { section: "system", sub: "events" };
    case "warEnded":
      return { section: "comms", sub: "alliance" };
    default: {
      const unexpected: never = kind;
      return unexpected;
    }
  }
}

/** Report-tab test ids kept for the fleet sub-tabs. */
export function reportTabTestId(sub: MessageSub): string {
  switch (sub) {
    case "spy":
      return "report-tab-espionage";
    case "combat":
      return "report-tab-combat";
    case "expeditions":
      return "report-tab-expeditions";
    case "transport":
      return "report-tab-transport";
    case "other":
      return "report-tab-other";
    case "mail":
      return "messages-tab-mail";
    case "rivals":
      return "messages-tab-rivals";
    case "friends":
      return "messages-tab-friends";
    case "alliance":
      return "messages-tab-alliance";
    case "alerts":
      return "inbox-filter-alerts";
    default:
      return `message-sub-${sub}`;
  }
}

export function unreadTestId(sub: MessageSub): string {
  switch (sub) {
    case "spy":
      return "report-tab-unread-espionage";
    case "combat":
      return "report-tab-unread-combat";
    case "expeditions":
      return "report-tab-unread-expeditions";
    case "transport":
      return "report-tab-unread-transport";
    case "other":
      return "report-tab-unread-other";
    default:
      return `report-tab-unread-${sub}`;
  }
}

export function pageCount(total: number, pageSize = MESSAGE_PAGE_SIZE): number {
  if (total <= 0) return 1;
  return Math.ceil(total / pageSize);
}

export function pageSlice<T>(items: readonly T[], page: number, pageSize = MESSAGE_PAGE_SIZE): T[] {
  const pages = pageCount(items.length, pageSize);
  const safe = Math.min(Math.max(1, page), pages);
  const start = (safe - 1) * pageSize;
  return items.slice(start, start + pageSize);
}

const memoryStars = new Map<string, Set<string>>();

export function starStorageKey(playerId: string): string {
  return `starhold-message-stars:${playerId}`;
}

export function readStars(
  playerId: string,
  storage?: { getItem(key: string): string | null } | null,
): Set<string> {
  if (storage) {
    try {
      const raw = storage.getItem(starStorageKey(playerId));
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          return new Set(parsed.filter((id): id is string => typeof id === "string"));
        }
      }
    } catch {
      /* a bad local list counts as not starred */
    }
  }
  return new Set(memoryStars.get(playerId) ?? []);
}

export function writeStars(
  playerId: string,
  ids: ReadonlySet<string>,
  storage?: { setItem(key: string, value: string): void } | null,
): void {
  const next = new Set(ids);
  memoryStars.set(playerId, next);
  if (!storage) return;
  try {
    storage.setItem(starStorageKey(playerId), JSON.stringify([...next]));
  } catch {
    /* private mode can refuse storage; the in-memory set still toggles */
  }
}

/** Returns true when the message is starred after the toggle. */
export function toggleStar(
  playerId: string,
  messageId: string,
  storage?: { getItem(key: string): string | null; setItem(key: string, value: string): void } | null,
): boolean {
  const next = readStars(playerId, storage);
  const on = !next.has(messageId);
  if (on) next.add(messageId);
  else next.delete(messageId);
  writeStars(playerId, next, storage);
  return on;
}

export function resetMessageBoardForTests(): void {
  memoryStars.clear();
}

/**
 * Ids the confirm step will remove.
 * Starred messages are spared, except on the Starred tab itself.
 */
export function idsForDeleteAll(
  rows: readonly { id: string; sub: MessageSub }[],
  section: MessageSection,
  sub: MessageSub | null,
  stars: ReadonlySet<string>,
): string[] {
  if (section === "starred") return rows.filter((row) => stars.has(row.id)).map((row) => row.id);
  return rows
    .filter((row) => row.sub === sub && !stars.has(row.id))
    .map((row) => row.id);
}
