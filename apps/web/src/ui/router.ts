import {
  ACCOUNT_MENU_PATHS,
  NAV_PAGES,
  accountMenuFromPath,
  allianceMsgFromUrl,
  allianceTabFromUrl,
  pageFromPath,
  pathForPage,
  rememberAllianceMsgView,
  rememberAllianceTab,
  shopTabFromUrl,
  type AccountMenuPage,
  type AllianceMsgView,
  type AllianceTab,
  type ShopTab,
  type NavPage,
} from "./nav";
import { schedulePaint, session } from "../session";

export type DeepLinkQuery = {
  playerId?: string | null;
  planetId?: string | null;
};

export type SessionUrlOpts = DeepLinkQuery & {
  /** Push a new history entry (default) vs replace current. */
  replace?: boolean;
  /** Override page; defaults to session.activePage. */
  page?: NavPage;
};

/** Read the active page from the current URL. */
export function pageFromLocation(
  loc: Pick<Location, "pathname"> = window.location,
): NavPage {
  return pageFromPath(loc.pathname);
}

export function shopTabFromLocation(
  loc?: Pick<Location, "pathname" | "search">,
): ShopTab {
  const current =
    loc ?? (typeof window === "undefined" ? null : window.location);
  if (!current) return "resources";
  return shopTabFromUrl(current.pathname, current.search);
}

/** Build a path + query for a nav destination. */
export function hrefForPage(
  page: NavPage,
  query: DeepLinkQuery = {},
): string {
  const url = new URL(pathForPage(page), "http://starhold.local");
  if (query.playerId) url.searchParams.set("playerId", query.playerId);
  if (query.planetId) url.searchParams.set("planet", query.planetId);
  return `${url.pathname}${url.search}`;
}

export function deepLinkFromSession(): DeepLinkQuery {
  return {
    playerId: session.view?.player.id ?? null,
    planetId: session.view?.planet.id ?? null,
  };
}

/**
 * Keep pathname + `playerId` / `planet` query in sync with session.
 * Drops `commander` (join bootstrap only).
 */
export function syncSessionUrl(opts: SessionUrlOpts = {}): void {
  if (typeof window === "undefined") return;
  const page = opts.page ?? session.activePage;
  session.activePage = page;

  const url = new URL(window.location.href);
  const legacyShopPath =
    url.pathname.replace(/\/+$/, "") === "/officers" ||
    url.pathname.replace(/\/+$/, "") === "/skills";
  const shopTab = shopTabFromUrl(url.pathname, url.search);
  const allianceTab = allianceTabFromUrl(url.pathname, url.search);
  const allianceMsg = allianceMsgFromUrl(url.search);
  url.pathname = session.accountMenu
    ? ACCOUNT_MENU_PATHS[session.accountMenu]
    : pathForPage(page);
  url.searchParams.delete("commander");
  if (page === "shop" && (legacyShopPath || url.searchParams.has("shopTab"))) {
    url.searchParams.set("shopTab", shopTab);
  }
  if (page === "alliances") {
    url.searchParams.set("allianceTab", allianceTab);
    rememberAllianceTab(allianceTab);
    if (allianceTab === "messaging") {
      url.searchParams.set("allianceMsg", allianceMsg);
      rememberAllianceMsgView(allianceMsg);
    } else {
      url.searchParams.delete("allianceMsg");
    }
  } else {
    url.searchParams.delete("allianceTab");
    url.searchParams.delete("allianceMsg");
  }

  const playerId =
    opts.playerId !== undefined
      ? opts.playerId
      : (session.view?.player.id ?? null);
  if (playerId) url.searchParams.set("playerId", playerId);
  else url.searchParams.delete("playerId");

  const planetId =
    opts.planetId !== undefined
      ? opts.planetId
      : (session.view?.planet.id ?? null);
  if (planetId) url.searchParams.set("planet", planetId);
  else url.searchParams.delete("planet");

  const next = `${url.pathname}${url.search}${url.hash}`;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (next === current || opts.replace) {
    window.history.replaceState({ page }, "", next);
    return;
  }
  window.history.pushState({ page }, "", next);
}

/** Navigate to a page (History API) and repaint. */
export function navigateTo(
  page: NavPage,
  opts: { replace?: boolean } = {},
): void {
  beforeNavigate?.();
  let leftAccountMenu = false;
  if (session.accountMenu) {
    leftAccountMenu = true;
    session.accountMenu = null;
    session.recoveryCodes = null;
    session.security = null;
    session.securityFor = null;
  }
  if (page === "galaxy" && (session.activePage !== "galaxy" || leftAccountMenu)) {
    session.galaxyScannersDue = true;
  }
  if (session.activePage === page) {
    syncSessionUrl({ replace: true, page });
    if (leftAccountMenu) schedulePaint();
    return;
  }
  session.activePage = page;
  syncSessionUrl({ replace: opts.replace, page });
  schedulePaint();
  onPageChange?.(page);
}

export function openAccountMenu(page: AccountMenuPage): void {
  if (session.accountMenu === "security" && page !== "security") {
    session.recoveryCodes = null;
  }
  session.accountMenu = page;
  switch (page) {
    case "security":
      session.security = null;
      session.securityFor = null;
      break;
    case "credits":
      break;
    case "help":
      break;
    default: {
      const exhaustive: never = page;
      return exhaustive;
    }
  }
  syncSessionUrl({ replace: false, page: session.activePage });
  schedulePaint();
}

export function openSecurity(): void {
  openAccountMenu("security");
}

export function openCredits(): void {
  openAccountMenu("credits");
}

export function closeAccountMenu(): void {
  session.accountMenu = null;
  session.recoveryCodes = null;
  syncSessionUrl({ replace: false, page: session.activePage });
  schedulePaint();
}

export function navigateShopTab(tab: ShopTab): void {
  if (typeof window === "undefined") return;
  session.activePage = "shop";
  session.accountMenu = null;
  session.recoveryCodes = null;
  const url = new URL(window.location.href);
  url.pathname = pathForPage("shop");
  url.searchParams.delete("commander");
  url.searchParams.set("shopTab", tab);
  window.history.pushState({ page: "shop", shopTab: tab }, "", url);
  schedulePaint();
}

export function navigateAllianceTab(tab: AllianceTab): void {
  if (typeof window === "undefined") return;
  session.activePage = "alliances";
  session.accountMenu = null;
  session.recoveryCodes = null;
  rememberAllianceTab(tab);
  const url = new URL(window.location.href);
  url.pathname = pathForPage("alliances");
  url.searchParams.delete("commander");
  url.searchParams.set("allianceTab", tab);
  if (tab === "messaging") {
    const msg = allianceMsgFromUrl(url.search);
    url.searchParams.set("allianceMsg", msg);
    rememberAllianceMsgView(msg);
  } else {
    url.searchParams.delete("allianceMsg");
  }
  window.history.pushState({ page: "alliances", allianceTab: tab }, "", url);
  schedulePaint();
}

export function navigateAllianceMsg(view: AllianceMsgView): void {
  if (typeof window === "undefined") return;
  session.activePage = "alliances";
  session.accountMenu = null;
  session.recoveryCodes = null;
  rememberAllianceTab("messaging");
  rememberAllianceMsgView(view);
  const url = new URL(window.location.href);
  url.pathname = pathForPage("alliances");
  url.searchParams.delete("commander");
  url.searchParams.set("allianceTab", "messaging");
  url.searchParams.set("allianceMsg", view);
  window.history.pushState({ page: "alliances", allianceTab: "messaging", allianceMsg: view }, "", url);
  schedulePaint();
}

let onPageChange: ((page: NavPage) => void) | null = null;
let beforeNavigate: (() => void) | null = null;

/** Fired after a real page change so the poll can fetch that page's slice. */
export function setOnPageChange(fn: ((page: NavPage) => void) | null): void {
  onPageChange = fn;
}

/** Close transient chrome (quick jump) before a navigation repaint. */
export function setBeforeNavigate(fn: (() => void) | null): void {
  beforeNavigate = fn;
}

let popBound = false;

/** Bind once: back/forward restores the routed page. */
export function ensurePopstateHandler(): void {
  if (popBound || typeof window === "undefined") return;
  popBound = true;
  window.addEventListener("popstate", () => {
    const account = accountMenuFromPath(window.location.pathname);
    if (account !== session.accountMenu) {
      session.accountMenu = account;
      session.security = null;
      session.securityFor = null;
      if (!account) session.recoveryCodes = null;
    }
    const previous = session.activePage;
    session.activePage = pageFromLocation();
    if (session.activePage === "galaxy") session.galaxyScannersDue = true;
    if (session.activePage !== previous) onPageChange?.(session.activePage);
    schedulePaint();
  });
}

export function navHrefMap(query: DeepLinkQuery): Record<NavPage, string> {
  const out = {} as Record<NavPage, string>;
  for (const page of NAV_PAGES) {
    out[page] = hrefForPage(page, query);
  }
  return out;
}
