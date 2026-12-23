import type { Hono } from "hono";

export interface AgentRouteBinding {
  method: string;
  path: string;
  tool: string;
  action?: string;
}

export interface AgentRouteExclusion {
  method: string;
  path: string;
  reason: string;
}

export const AGENT_PLAYER_ROUTES: readonly AgentRouteBinding[] = [
  { method: "GET", path: "/api/lobby", tool: "get_view", action: "lobby" },
  { method: "GET", path: "/api/reports/:shareCode", tool: "get_reports", action: "share" },
  { method: "GET", path: "/api/universe", tool: "get_view", action: "universe" },
  { method: "GET", path: "/api/state", tool: "get_state" },
  { method: "GET", path: "/api/highscores/categories", tool: "get_view", action: "highscores" },
  { method: "POST", path: "/api/upgrade", tool: "act", action: "build" },
  { method: "POST", path: "/api/salvage/repair", tool: "act", action: "salvageRepair" },
  { method: "POST", path: "/api/salvage/burn", tool: "act", action: "salvageBurn" },
  { method: "POST", path: "/api/shop/buy-item", tool: "act", action: "buyItem" },
  { method: "POST", path: "/api/build-ship", tool: "act", action: "ship" },
  { method: "POST", path: "/api/build-defense", tool: "act", action: "defense" },
  { method: "POST", path: "/api/research", tool: "act", action: "research" },
  { method: "POST", path: "/api/queue/building", tool: "act", action: "build" },
  { method: "POST", path: "/api/queue/ship", tool: "act", action: "ship" },
  { method: "POST", path: "/api/queue/defense", tool: "act", action: "defense" },
  { method: "POST", path: "/api/queue/research", tool: "act", action: "research" },
  { method: "POST", path: "/api/queue/cancel", tool: "act", action: "cancel" },
  { method: "POST", path: "/api/queue/reorder", tool: "act", action: "reorder" },
  { method: "POST", path: "/api/select-planet", tool: "act", action: "selectPlanet" },
  { method: "POST", path: "/api/rename-planet", tool: "act", action: "rename" },
  { method: "POST", path: "/api/launch-fleet", tool: "act", action: "fleet" },
  { method: "POST", path: "/api/fleet/recall", tool: "act", action: "recall" },
  { method: "POST", path: "/api/fleet-preset", tool: "act", action: "preset" },
  { method: "POST", path: "/api/launch-max-expeditions", tool: "act", action: "maxExpeditions" },
  { method: "POST", path: "/api/scan-system", tool: "act", action: "scan" },
  { method: "POST", path: "/api/claim-goal", tool: "act", action: "claimGoal" },
  { method: "POST", path: "/api/alliance/challenge/claim", tool: "act", action: "claimChallenge" },
  { method: "POST", path: "/api/bounty/claim", tool: "act", action: "claimBounty" },
  { method: "POST", path: "/api/onboarding/claim", tool: "act", action: "claimOnboarding" },
  { method: "POST", path: "/api/claim-all-rewards", tool: "act", action: "claimRewards" },
  { method: "POST", path: "/api/claim-daily-chest", tool: "act", action: "claimChest" },
  { method: "POST", path: "/api/onboarding/dismiss", tool: "act", action: "dismissOnboarding" },
  { method: "POST", path: "/api/midgame/dismiss", tool: "act", action: "dismissMidgame" },
  { method: "POST", path: "/api/whats-new/dismiss", tool: "act", action: "dismissWhatsNew" },
  { method: "POST", path: "/api/vacation", tool: "act", action: "vacation" },
  { method: "POST", path: "/api/claim-daily", tool: "act", action: "claimDaily" },
  { method: "POST", path: "/api/activate-officer", tool: "act", action: "activateOfficer" },
  { method: "POST", path: "/api/raise-officer", tool: "act", action: "raiseOfficer" },
  { method: "POST", path: "/api/delete-messages", tool: "act", action: "deleteMessages" },
  { method: "POST", path: "/api/unlock-skill", tool: "act", action: "unlockSkill" },
  { method: "POST", path: "/api/shop/trade", tool: "act", action: "shopTrade" },
  { method: "POST", path: "/api/shop/merchant", tool: "act", action: "merchant" },
  { method: "GET", path: "/api/market/offers", tool: "get_view", action: "market" },
  { method: "POST", path: "/api/market/offers", tool: "act", action: "marketPost" },
  { method: "POST", path: "/api/market/offers/cancel", tool: "act", action: "marketCancel" },
  { method: "POST", path: "/api/market/offers/accept", tool: "act", action: "marketAccept" },
  { method: "GET", path: "/api/alliance", tool: "get_view", action: "alliance" },
  { method: "GET", path: "/api/alliance/list", tool: "get_view", action: "allianceList" },
  { method: "POST", path: "/api/alliance/create", tool: "act", action: "allianceCreate" },
  { method: "POST", path: "/api/alliance/join", tool: "act", action: "allianceJoin" },
  { method: "POST", path: "/api/alliance/request/approve", tool: "act", action: "allianceApprove" },
  { method: "POST", path: "/api/alliance/request/reject", tool: "act", action: "allianceReject" },
  { method: "POST", path: "/api/alliance/request/cancel", tool: "act", action: "allianceCancelRequest" },
  { method: "POST", path: "/api/alliance/leave", tool: "act", action: "allianceLeave" },
  { method: "POST", path: "/api/alliance/invite", tool: "act", action: "allianceInvite" },
  { method: "POST", path: "/api/alliance/kick", tool: "act", action: "allianceKick" },
  { method: "POST", path: "/api/alliance/set-role", tool: "act", action: "allianceSetRole" },
  { method: "POST", path: "/api/alliance/set-join-mode", tool: "act", action: "allianceSetJoinMode" },
  { method: "POST", path: "/api/alliance/set-recruiting", tool: "act", action: "allianceSetRecruiting" },
  { method: "POST", path: "/api/alliance/set-class", tool: "act", action: "allianceSetClass" },
  { method: "POST", path: "/api/alliance/donate", tool: "act", action: "allianceDonate" },
  { method: "POST", path: "/api/alliance/research/buy", tool: "act", action: "allianceResearch" },
  { method: "POST", path: "/api/alliance/notices", tool: "act", action: "allianceNotice" },
  { method: "POST", path: "/api/alliance/notices/edit", tool: "act", action: "allianceNoticeEdit" },
  { method: "POST", path: "/api/alliance/notices/delete", tool: "act", action: "allianceNoticeDelete" },
  { method: "POST", path: "/api/alliance/title", tool: "act", action: "allianceTitle" },
  { method: "GET", path: "/api/alliance/chat", tool: "get_view", action: "allianceChat" },
  { method: "POST", path: "/api/alliance/chat", tool: "act", action: "allianceChat" },
  { method: "GET", path: "/api/alliance/intel", tool: "get_view", action: "allianceIntel" },
  { method: "POST", path: "/api/alliance/intel/share", tool: "act", action: "allianceIntelShare" },
  { method: "DELETE", path: "/api/alliance/intel/:id", tool: "act", action: "allianceIntelDelete" },
  { method: "GET", path: "/api/alliance/markers", tool: "get_view", action: "allianceMarkers" },
  { method: "POST", path: "/api/alliance/markers", tool: "act", action: "allianceMarker" },
  { method: "DELETE", path: "/api/alliance/markers/:id", tool: "act", action: "allianceMarkerDelete" },
  { method: "POST", path: "/api/alliance/plan-strike", tool: "act", action: "alliancePlanStrike" },
  { method: "GET", path: "/api/alliance/mail", tool: "get_view", action: "allianceMail" },
  { method: "POST", path: "/api/alliance/mail", tool: "act", action: "allianceMail" },
  { method: "GET", path: "/api/mail", tool: "get_view", action: "mail" },
  { method: "POST", path: "/api/mail", tool: "act", action: "mailSend" },
  { method: "DELETE", path: "/api/mail/:id", tool: "act", action: "mailDelete" },
  { method: "GET", path: "/api/friends", tool: "get_view", action: "friends" },
  { method: "POST", path: "/api/friends/request", tool: "act", action: "friendRequest" },
  { method: "POST", path: "/api/friends/accept", tool: "act", action: "friendAccept" },
  { method: "POST", path: "/api/friends/decline", tool: "act", action: "friendDecline" },
  { method: "POST", path: "/api/friends/cancel", tool: "act", action: "friendCancel" },
  { method: "POST", path: "/api/friends/remove", tool: "act", action: "friendRemove" },
  { method: "GET", path: "/api/blocks", tool: "get_view", action: "blocks" },
  { method: "POST", path: "/api/blocks", tool: "act", action: "block" },
  { method: "GET", path: "/api/push/config", tool: "get_view", action: "pushConfig" },
  { method: "POST", path: "/api/push/subscribe", tool: "act", action: "pushSubscribe" },
  { method: "POST", path: "/api/push/unsubscribe", tool: "act", action: "pushUnsubscribe" },
  { method: "GET", path: "/api/push/pending", tool: "get_view", action: "pushPending" },
  { method: "POST", path: "/api/alliance/diplomacy/nap", tool: "act", action: "allianceNap" },
  { method: "POST", path: "/api/alliance/diplomacy/nap/accept", tool: "act", action: "allianceNapAccept" },
  { method: "POST", path: "/api/alliance/diplomacy/war", tool: "act", action: "allianceWar" },
  { method: "POST", path: "/api/alliance/war/join", tool: "act", action: "allianceWarJoin" },
  { method: "POST", path: "/api/alliance/war/join/accept", tool: "act", action: "allianceWarJoinAccept" },
  { method: "POST", path: "/api/alliance/war/join/reject", tool: "act", action: "allianceWarJoinReject" },
  { method: "POST", path: "/api/alliance/war/surrender", tool: "act", action: "allianceWarSurrender" },
  { method: "POST", path: "/api/alliance/war-capital", tool: "act", action: "allianceWarCapital" },
  { method: "POST", path: "/api/alliance/diplomacy/cancel", tool: "act", action: "allianceDiplomacyCancel" },
  { method: "POST", path: "/api/alliance/disband", tool: "act", action: "allianceDisband" },
  { method: "GET", path: "/api/class/catalog", tool: "get_view", action: "classCatalog" },
  { method: "POST", path: "/api/class/choose", tool: "act", action: "classChoose" },
  { method: "POST", path: "/api/class/change", tool: "act", action: "classChange" },
  { method: "POST", path: "/api/occupy", tool: "act", action: "occupy" },
  { method: "POST", path: "/api/relocate-colony", tool: "act", action: "relocate" },
  { method: "POST", path: "/api/abandon-colony", tool: "act", action: "abandonColony" },
  { method: "POST", path: "/api/abandon-occupation", tool: "act", action: "abandonOccupation" },
  { method: "POST", path: "/api/swarm-produce", tool: "act", action: "swarmProduce" },
  { method: "POST", path: "/api/events/read", tool: "act", action: "eventsRead" },
  { method: "POST", path: "/api/season/claim", tool: "act", action: "seasonClaim" },
  { method: "POST", path: "/api/cosmetics/title", tool: "act", action: "cosmeticTitle" },
  { method: "POST", path: "/api/cosmetics/planet-skin", tool: "act", action: "cosmeticSkin" },
  { method: "POST", path: "/api/mini-resolve", tool: "act", action: "miniResolve" },
  { method: "POST", path: "/api/mini-relocate", tool: "act", action: "miniRelocate" },
  { method: "POST", path: "/api/invite", tool: "act", action: "invite" },
  { method: "GET", path: "/api/auth/me", tool: "get_view", action: "me" },
  { method: "ALL", path: "/mcp", tool: "mcp" },
];

export const AGENT_ROUTE_EXCLUSIONS: readonly AgentRouteExclusion[] = [
  { method: "POST", path: "/api/auth/signup", reason: "session signup" },
  { method: "POST", path: "/api/auth/login", reason: "session login" },
  { method: "POST", path: "/api/auth/claim", reason: "session claim" },
  { method: "POST", path: "/api/auth/logout", reason: "session logout" },
  { method: "POST", path: "/api/auth/join", reason: "session commander pick" },
  { method: "POST", path: "/api/join", reason: "guest commander create" },
  { method: "GET", path: "/api/account/security", reason: "account security" },
  { method: "POST", path: "/api/account/password", reason: "password" },
  { method: "POST", path: "/api/account/sessions/revoke-others", reason: "sessions" },
  { method: "POST", path: "/api/account/recovery-codes", reason: "recovery codes" },
  { method: "POST", path: "/api/auth/recover", reason: "recovery codes" },
  { method: "POST", path: "/api/auth/reset/request", reason: "email reset" },
  { method: "POST", path: "/api/auth/reset/confirm", reason: "email reset" },
  { method: "GET", path: "/api/auth/reset/mock", reason: "email reset" },
  { method: "GET", path: "/api/auth/providers", reason: "oauth" },
  { method: "GET", path: "/api/auth/oauth/:provider/start", reason: "oauth link" },
  { method: "GET", path: "/api/auth/oauth/mock/authorize", reason: "oauth link" },
  { method: "GET", path: "/api/auth/oauth/:provider/callback", reason: "oauth link" },
  { method: "POST", path: "/api/auth/oauth/:provider/unlink", reason: "oauth unlink" },
  { method: "GET", path: "/api/account/agent-keys", reason: "agent keys" },
  { method: "POST", path: "/api/account/agent-keys", reason: "agent keys" },
  { method: "POST", path: "/api/account/agent-keys/revoke", reason: "agent keys" },
  { method: "POST", path: "/api/admin/rollback-rows", reason: "admin" },
  { method: "GET", path: "/api/health", reason: "infra" },
  { method: "GET", path: "/api/profile/:case", reason: "cpu profile" },
  { method: "POST", path: "/api/e2e/discover-mini", reason: "e2e hook" },
  { method: "POST", path: "/api/e2e/grant", reason: "e2e hook" },
  { method: "POST", path: "/api/e2e/graduate-newbie", reason: "e2e hook" },
  { method: "POST", path: "/api/season/hook", reason: "e2e hook" },
  { method: "POST", path: "/api/fleet/logistics", reason: "Gather/spread logistics is not on the agent connector yet; a real logistics action is planned next." },
];

export const AGENT_KEY_FORBIDDEN_ROUTES: readonly AgentRouteExclusion[] =
  AGENT_ROUTE_EXCLUSIONS.filter((row) =>
    [
      "password",
      "sessions",
      "recovery codes",
      "email reset",
      "oauth link",
      "oauth unlink",
      "agent keys",
      "admin",
      "account security",
    ].includes(row.reason),
  );

export function routeKey(method: string, path: string): string {
  return `${method.toUpperCase()} ${path}`;
}

export function registeredHttpRoutes(app: Hono): Array<{ method: string; path: string }> {
  const seen = new Set<string>();
  const out: Array<{ method: string; path: string }> = [];
  for (const route of app.routes) {
    if (route.method === "ALL" && route.path !== "/mcp") continue;
    if (!route.path.startsWith("/api") && route.path !== "/mcp") continue;
    const key = routeKey(route.method, route.path);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ method: route.method, path: route.path });
  }
  return out;
}

export function pathMatches(pattern: string, path: string): boolean {
  const patternParts = pattern.split("/");
  const pathParts = path.split("/");
  if (patternParts.length !== pathParts.length) return false;
  return patternParts.every((part, i) => part.startsWith(":") || part === pathParts[i]);
}

export function isAgentKeyForbidden(method: string, path: string): boolean {
  return AGENT_KEY_FORBIDDEN_ROUTES.some(
    (row) =>
      (row.method === method || row.method === "ALL") && pathMatches(row.path, path),
  );
}
