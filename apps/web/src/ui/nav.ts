/** Classic shell destinations with real URL paths (Round 2 contract §3). */
export const NAV_PAGES = [
  "overview",
  "goals",
  "buildings",
  "defenses",
  "shipyard",
  "research",
  "empire",
  "fleet",
  "simulator",
  "galaxy",
  "shop",
  "highscore",
  "alliances",
  "seasons",
  "messages",
] as const;

export type NavPage = (typeof NAV_PAGES)[number];

/** Fixed phone bar. The rest of NAV_PAGES live under More. */
export const PHONE_BAR_PAGES = [
  "overview",
  "fleet",
  "galaxy",
  "messages",
] as const satisfies readonly NavPage[];

export const PHONE_MORE_PAGES: NavPage[] = NAV_PAGES.filter(
  (page) => !(PHONE_BAR_PAGES as readonly string[]).includes(page),
);

export type ShopTab = "items" | "resources" | "officers" | "skills" | "market";

export const SHOP_TABS: readonly ShopTab[] = [
  "items",
  "resources",
  "officers",
  "skills",
  "market",
];

export function isShopTab(value: string | null | undefined): value is ShopTab {
  return typeof value === "string" && SHOP_TABS.some((tab) => tab === value);
}

export function shopTabFromUrl(pathname: string, search: string): ShopTab {
  const queryTab = new URLSearchParams(search).get("shopTab");
  if (isShopTab(queryTab)) return queryTab;
  const path = pathname.replace(/\/+$/, "");
  if (path === "/items") return "items";
  if (path === "/officers") return "officers";
  if (path === "/skills") return "skills";
  return "items";
}

export type AllianceTab =
  | "overview"
  | "applications"
  | "research"
  | "command"
  | "messaging"
  | "settings";

export const ALLIANCE_TABS: readonly AllianceTab[] = [
  "overview",
  "applications",
  "research",
  "command",
  "messaging",
  "settings",
];

export const ALLIANCE_TAB_LABELS: Record<AllianceTab, string> = {
  overview: "Overview",
  applications: "Applications",
  research: "Research",
  command: "Class · War · Goals",
  messaging: "Messaging",
  settings: "Settings",
};

export type AllianceMsgView = "internal" | "external";

export const ALLIANCE_MSG_VIEWS: readonly AllianceMsgView[] = [
  "internal",
  "external",
];

const ALLIANCE_TAB_SESSION_KEY = "starhold-alliance-tab";
const ALLIANCE_MSG_SESSION_KEY = "starhold-alliance-msg";

export function isAllianceTab(value: string | null | undefined): value is AllianceTab {
  return typeof value === "string" && ALLIANCE_TABS.some((tab) => tab === value);
}

export function isAllianceMsgView(
  value: string | null | undefined,
): value is AllianceMsgView {
  return typeof value === "string" && ALLIANCE_MSG_VIEWS.some((view) => view === value);
}

function readSessionValue(key: string): string | null {
  try {
    if (typeof sessionStorage === "undefined") return null;
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSessionValue(key: string, value: string): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.setItem(key, value);
  } catch {
    /* session storage may be blocked */
  }
}

export function rememberAllianceTab(tab: AllianceTab): void {
  writeSessionValue(ALLIANCE_TAB_SESSION_KEY, tab);
}

export function rememberAllianceMsgView(view: AllianceMsgView): void {
  writeSessionValue(ALLIANCE_MSG_SESSION_KEY, view);
}

export function allianceTabFromUrl(pathname: string, search: string): AllianceTab {
  const queryTab = new URLSearchParams(search).get("allianceTab");
  if (queryTab != null) return isAllianceTab(queryTab) ? queryTab : "overview";
  const remembered = readSessionValue(ALLIANCE_TAB_SESSION_KEY);
  if (isAllianceTab(remembered)) return remembered;
  void pathname;
  return "overview";
}

export function allianceMsgFromUrl(search: string): AllianceMsgView {
  const queryView = new URLSearchParams(search).get("allianceMsg");
  if (isAllianceMsgView(queryView)) return queryView;
  const remembered = readSessionValue(ALLIANCE_MSG_SESSION_KEY);
  if (isAllianceMsgView(remembered)) return remembered;
  return "internal";
}

export function allianceChatPollOpen(
  page: string,
  search: string,
  pathname = "/alliances",
): boolean {
  return (
    page === "alliances" &&
    allianceTabFromUrl(pathname, search) === "messaging" &&
    allianceMsgFromUrl(search) === "internal"
  );
}

export function allianceMailFetchOpen(
  page: string,
  search: string,
  pathname = "/alliances",
): boolean {
  return (
    page === "alliances" &&
    allianceTabFromUrl(pathname, search) === "messaging" &&
    allianceMsgFromUrl(search) === "external"
  );
}

export const NAV_LABELS: Record<NavPage, string> = {
  overview: "Overview",
  goals: "Goals",
  buildings: "Buildings",
  defenses: "Defenses",
  shipyard: "Shipyard",
  research: "Research",
  empire: "Empire",
  fleet: "Fleet",
  simulator: "Simulator",
  galaxy: "Galaxy",
  shop: "Shop",
  highscore: "Highscore",
  alliances: "Alliances",
  seasons: "Seasons",
  messages: "Messages",
};

/** Canonical path for each page (`/` also resolves to overview). */
export const NAV_PATHS: Record<NavPage, string> = {
  overview: "/overview",
  goals: "/goals",
  buildings: "/buildings",
  defenses: "/defenses",
  shipyard: "/shipyard",
  research: "/research",
  empire: "/empire",
  fleet: "/fleet",
  simulator: "/simulator",
  galaxy: "/galaxy",
  shop: "/shop",
  highscore: "/highscore",
  alliances: "/alliances",
  seasons: "/seasons",
  messages: "/messages",
};

/** Account pages. Not part of the game nav union. Credits and Help stay visible when signed out. */
export const ACCOUNT_MENU = ["security", "credits", "help"] as const;
export type AccountMenuPage = (typeof ACCOUNT_MENU)[number];

export const ACCOUNT_MENU_LABELS: Record<AccountMenuPage, string> = {
  security: "Security",
  credits: "Credits",
  help: "Help",
};

export const ACCOUNT_MENU_PATHS: Record<AccountMenuPage, string> = {
  security: "/security",
  credits: "/credits",
  help: "/help",
};

export function accountMenuFromPath(pathname: string): AccountMenuPage | null {
  const raw = pathname.replace(/\/+$/, "") || "/";
  for (const page of ACCOUNT_MENU) {
    if (raw === ACCOUNT_MENU_PATHS[page]) return page;
  }
  return null;
}

/** Legacy panel ids / paths → current page (Round 1 → Round 2). */
const LEGACY_PAGE_ALIASES: Record<string, NavPage> = {
  resources: "buildings",
  facilities: "buildings",
  defense: "defenses",
  officers: "shop",
  skills: "shop",
};

export function isNavPage(value: string | null | undefined): value is NavPage {
  return (
    typeof value === "string" &&
    (NAV_PAGES as readonly string[]).includes(value)
  );
}

export function pathForPage(page: NavPage): string {
  return NAV_PATHS[page];
}

/**
 * Map a pathname (no query) to a nav page.
 * Accepts `/`, `/overview`, and legacy panel paths including `/officers` and `/skills`.
 */
export function pageFromPath(pathname: string): NavPage {
  const raw = pathname.replace(/\/+$/, "") || "/";
  if (raw === "/" || raw === "") return "overview";
  const segment = raw.startsWith("/") ? raw.slice(1) : raw;
  const first = segment.split("/")[0]?.toLowerCase() ?? "";
  if (isNavPage(first)) return first;
  const legacy = LEGACY_PAGE_ALIASES[first];
  if (legacy) return legacy;
  return "overview";
}

export function resolveNavPage(
  value: string | null | undefined,
): NavPage | null {
  if (!value) return null;
  if (isNavPage(value)) return value;
  return LEGACY_PAGE_ALIASES[value] ?? null;
}

/** Secondary jump beside a primary nav row. Anchors are ids on that page. */
export type NavShortcutId = "fleet-movement" | "tech-tree" | "resource-energy";

export type NavShortcut = {
  id: NavShortcutId;
  page: NavPage;
  anchor: string;
  label: string;
  title: string;
};

export const NAV_SHORTCUTS: readonly NavShortcut[] = [
  {
    id: "fleet-movement",
    page: "fleet",
    anchor: "fleet-movement",
    label: "Move",
    title: "Fleet movement",
  },
  {
    id: "tech-tree",
    page: "research",
    anchor: "research-tree",
    label: "Tree",
    title: "Tech tree",
  },
  {
    id: "resource-energy",
    page: "buildings",
    anchor: "resource-energy-settings",
    label: "Energy",
    title: "Resource and energy settings",
  },
];

const NAV_SHORTCUT_ANCHORS = new Set(NAV_SHORTCUTS.map((row) => row.anchor));

export function navShortcutFor(page: NavPage): NavShortcut | null {
  return NAV_SHORTCUTS.find((row) => row.page === page) ?? null;
}

export function isNavShortcutAnchor(value: string | null | undefined): value is string {
  return typeof value === "string" && NAV_SHORTCUT_ANCHORS.has(value);
}
