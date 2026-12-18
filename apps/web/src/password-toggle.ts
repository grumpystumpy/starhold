const TARGET_SELECTOR =
  '#auth-password, #password-reset-password, #recover-password, [data-testid="security-current-password"], [data-testid="security-next-password"], [data-testid="security-recovery-current"]';

function eyeSvg(): string {
  return '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
}

function enhanceInput(input: HTMLInputElement): void {
  if (input.dataset.passwordToggleEnhanced === "true") return;
  if (input.parentElement?.classList.contains("password-toggle-wrap")) {
    input.dataset.passwordToggleEnhanced = "true";
    return;
  }

  input.dataset.passwordToggleEnhanced = "true";
  if (!input.id) {
    const testId = input.getAttribute("data-testid");
    if (testId) input.id = testId;
  }

  const wrap = input.ownerDocument.createElement("span");
  wrap.className = "password-toggle-wrap";
  input.before(wrap);
  wrap.appendChild(input);

  const button = input.ownerDocument.createElement("button");
  button.type = "button";
  button.className = "password-toggle";
  button.setAttribute("aria-label", "Show password");
  button.setAttribute("aria-pressed", "false");
  button.innerHTML = eyeSvg();
  if (input.id) button.setAttribute("aria-controls", input.id);

  wrap.appendChild(button);

  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
  });

  button.addEventListener("click", (event) => {
    const revealed = input.type !== "text";
    const start = input.selectionStart;
    const end = input.selectionEnd;
    input.type = revealed ? "text" : "password";
    button.setAttribute("aria-label", revealed ? "Hide password" : "Show password");
    button.setAttribute("aria-pressed", revealed ? "true" : "false");

    if (start !== null && end !== null) {
      try {
        input.setSelectionRange(start, end);
      } catch {
        // Some mobile input implementations do not expose selection ranges.
      }
    }
    if ((event as MouseEvent).detail > 0) input.focus();
  });
}

export function enhancePasswordToggles(doc: Document = document): void {
  doc.querySelectorAll<HTMLInputElement>(TARGET_SELECTOR).forEach(enhanceInput);
}

export function startPasswordToggles(doc: Document = document): void {
  enhancePasswordToggles(doc);
  const app = doc.getElementById("app") ?? doc.body;
  if (!app) return;

  const observer = new MutationObserver(() => enhancePasswordToggles(doc));
  observer.observe(app, { childList: true, subtree: true });
}
