import { keyboardShortcutsHelpHtml } from "../keyboard-shortcut-map";
import { session } from "../session";
import { ACCOUNT_MENU_LABELS, ACCOUNT_MENU_PATHS } from "./nav";
import { escapeAttr, escapeHtml } from "./render-escape";
import { closeAccountMenu, openAccountMenu } from "./router";

/** Plain-language quick start. Wording stays inside rules the game already uses. */
export function helpPageHtml(): string {
  return `
    <section class="panel help-guide" data-testid="help-panel">
      <h2>Quick guide</h2>
      <p><a href="/" data-help-back data-testid="help-back">Back</a></p>
      <h3>Resources &amp; Energy</h3>
      <p>Metal, crystal, and deuterium are what you spend to build. The top bar shows how much you have and how fast it comes in.</p>
      <p>Energy powers the mines. The Energy tile shows the net, produced minus used, then how much was produced and how much was used. When used energy is higher than produced, production slows. The Solar Array is what makes energy.</p>
      <h3>Buildings &amp; Research</h3>
      <p>Buildings go up on the colony you have open. The Ore Mine, Crystalizer, and Deuterium Extractor bring in metal, crystal, and deuterium, and they use energy. Raise the Solar Array when energy runs short.</p>
      <p>Research covers your whole empire. Build a Research Lab, then start a technology on the Research page. Some buildings and ships stay locked until that research is finished.</p>
      <h3>Ships &amp; Fleets</h3>
      <p>The Shipyard builds ships. They stay in orbit until you send them.</p>
      <p>Sending a fleet opens a review of the mission, destination, flight time, and fuel before Send. Fuel is deuterium.</p>
      <h3>Saving your progress</h3>
      <p>As a guest, this commander stays in this browser. Save your progress signs you up and keeps this same commander.</p>
      <p>Signed in, log in again on this account to come back to the same worlds. Logging out does not delete them.</p>
      ${keyboardShortcutsHelpHtml()}
    </section>`;
}

export function helpNavHtml(active: boolean, href: string, testId = "nav-help"): string {
  const cls = active ? "nav-link active" : "nav-link";
  return `<li><a href="${escapeAttr(href)}" class="${cls}" data-account-nav="help" data-testid="${escapeAttr(testId)}">${escapeHtml(ACCOUNT_MENU_LABELS.help)}</a></li>`;
}

export function helpHref(pathQuery: string): string {
  return `${ACCOUNT_MENU_PATHS.help}${pathQuery}`;
}

type HelpClickEvent = {
  target: EventTarget | null;
  preventDefault: () => void;
};

function withClosest(target: EventTarget | null): { closest: (sel: string) => unknown } | null {
  if (!target || typeof target !== "object" || !("closest" in target)) return null;
  if (typeof (target as { closest?: unknown }).closest !== "function") return null;
  return target as { closest: (sel: string) => unknown };
}

function closePhoneMoreSheet(): void {
  session.phoneMoreOpen = false;
  const doc = globalThis.document;
  if (!doc || typeof doc.querySelector !== "function") return;
  const sheet = doc.querySelector('[data-testid="phone-more"]');
  if (sheet && "toggleAttribute" in sheet && typeof sheet.toggleAttribute === "function") {
    sheet.toggleAttribute("hidden", true);
  }
  const button = doc.querySelector('[data-testid="phone-bottom-more"]');
  if (button && "setAttribute" in button && typeof button.setAttribute === "function") {
    button.setAttribute("aria-expanded", "false");
  }
}

/** In-app Help links. The account-nav switch lives in a file this change does not edit. */
export function handleHelpClick(ev: HelpClickEvent): boolean {
  const el = withClosest(ev.target);
  if (!el) return false;
  if (el.closest('[data-account-nav="help"]')) {
    ev.preventDefault();
    closePhoneMoreSheet();
    openAccountMenu("help");
    return true;
  }
  if (el.closest("[data-help-back]")) {
    ev.preventDefault();
    closeAccountMenu();
    return true;
  }
  return false;
}

let helpClicksBound = false;

export function bindHelpClicks(): void {
  if (helpClicksBound) return;
  helpClicksBound = true;
  const doc = globalThis.document;
  if (!doc || typeof doc.addEventListener !== "function") return;
  doc.addEventListener("click", (ev) => {
    handleHelpClick(ev as MouseEvent);
  });
}

bindHelpClicks();
