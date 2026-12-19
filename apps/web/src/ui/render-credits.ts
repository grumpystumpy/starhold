import { ACCOUNT_MENU_LABELS, ACCOUNT_MENU_PATHS } from "./nav";
import { escapeAttr, escapeHtml } from "./render-escape";

export function creditsNavHtml(active: boolean, href: string): string {
  const cls = active ? "nav-link active" : "nav-link";
  return `<li><a href="${escapeAttr(href)}" class="${cls}" data-account-nav="credits" data-testid="nav-credits">${escapeHtml(ACCOUNT_MENU_LABELS.credits)}</a></li>`;
}

export function creditsHref(pathQuery: string): string {
  return `${ACCOUNT_MENU_PATHS.credits}${pathQuery}`;
}
