import { isIosInstall, isStandalone } from "./pwa-policy";

/** Local cache of a successful subscribe. Missing or anything but `1` is off. */
export const PUSH_STORAGE_KEY = "starhold-push";
export const PUSH_ENDPOINT_KEY = "starhold-push-endpoint";

export const PUSH_DENIED_MESSAGE =
  "Notifications are blocked. Allow them in the browser settings, then turn Push alerts on again.";

export const PUSH_UNSUPPORTED_NOTE =
  "Push alerts need the Home Screen app on iPhone, or a browser that supports them.";

export interface PushStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PushHtmlState {
  supported: boolean;
  enabled: boolean;
  testId: string;
  toggleTestId: string;
  unsupportedTestId: string;
  deniedTestId: string;
}

export interface PushSupportInput {
  userAgent: string;
  touchPoints: number;
  standalone: boolean;
  hasNotification: boolean;
  hasPushManager: boolean;
  hasServiceWorker: boolean;
}

export interface PushSubscriptionKeys {
  endpoint: string;
  p256dh: string;
  auth: string;
  unsubscribe: () => Promise<void>;
}

export interface PushFetchResponse {
  ok: boolean;
  status: number;
  json: () => Promise<{ enabled?: boolean; publicKey?: string | null; error?: string }>;
}

export interface PushClient {
  permission: NotificationPermission;
  requestPermission: () => Promise<NotificationPermission>;
  subscribe: (key: Uint8Array) => Promise<PushSubscriptionKeys>;
  unsubscribe: () => Promise<void>;
  fetchImpl: (url: string, init: RequestInit) => Promise<PushFetchResponse>;
  storage: PushStorage;
}

function browserStorage(): PushStorage | null {
  try {
    const storage = globalThis.localStorage;
    if (!storage || typeof storage.getItem !== "function") return null;
    return storage;
  } catch {
    return null;
  }
}

export function readPushEnabled(storage: Pick<PushStorage, "getItem"> | null = browserStorage()): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(PUSH_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function readPushEndpoint(storage: Pick<PushStorage, "getItem"> | null = browserStorage()): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(PUSH_ENDPOINT_KEY);
  } catch {
    return null;
  }
}

export function pushSupported(input: PushSupportInput): boolean {
  const ios = isIosInstall(input.userAgent, input.touchPoints);
  if (ios && !input.standalone) return false;
  return input.hasNotification && input.hasPushManager && input.hasServiceWorker;
}

export function pushSupportFromBrowser(): boolean {
  const nav = globalThis.navigator as (Navigator & { standalone?: boolean }) | undefined;
  const standalone =
    typeof matchMedia === "function"
      ? isStandalone(nav?.standalone, matchMedia("(display-mode: standalone)").matches)
      : isStandalone(nav?.standalone, false);
  return pushSupported({
    userAgent: nav?.userAgent ?? "",
    touchPoints: nav?.maxTouchPoints ?? 0,
    standalone,
    hasNotification: typeof Notification !== "undefined",
    hasPushManager: typeof PushManager !== "undefined",
    hasServiceWorker: Boolean(nav?.serviceWorker),
  });
}

function htmlState(partial?: Partial<PushHtmlState>): PushHtmlState {
  return {
    supported: partial?.supported ?? pushSupportFromBrowser(),
    enabled: partial?.enabled ?? readPushEnabled(),
    testId: partial?.testId ?? "push-settings",
    toggleTestId: partial?.toggleTestId ?? "push-toggle",
    unsupportedTestId: partial?.unsupportedTestId ?? "push-unsupported",
    deniedTestId: partial?.deniedTestId ?? "push-denied",
  };
}

export function pushSettingsHtml(partial?: Partial<PushHtmlState>): string {
  const state = htmlState(partial);
  if (!state.supported) {
    return `<li class="nav-settings nav-push" data-testid="${state.testId}"><p class="nav-push-note" data-testid="${state.unsupportedTestId}">${PUSH_UNSUPPORTED_NOTE}</p></li>`;
  }
  const pressed = state.enabled ? "true" : "false";
  const label = state.enabled ? "Push alerts on" : "Push alerts off";
  return `<li class="nav-settings nav-push" data-testid="${state.testId}"><button type="button" class="nav-link" data-push-toggle data-testid="${state.toggleTestId}" aria-pressed="${pressed}" aria-label="${label}">${label}</button><p class="nav-push-note" data-push-status data-testid="${state.deniedTestId}" hidden></p></li>`;
}

export function phonePushSettingsHtml(partial?: Partial<PushHtmlState>): string {
  return pushSettingsHtml({
    testId: "phone-push-settings",
    toggleTestId: "phone-push-toggle",
    unsupportedTestId: "phone-push-unsupported",
    deniedTestId: "phone-push-denied",
    ...partial,
  });
}

export function paintPushToggle(button: HTMLElement, enabled: boolean): void {
  const label = enabled ? "Push alerts on" : "Push alerts off";
  button.setAttribute("aria-pressed", enabled ? "true" : "false");
  button.setAttribute("aria-label", label);
  button.textContent = label;
}

export function showPushStatus(root: ParentNode, message: string): void {
  root.querySelectorAll<HTMLElement>("[data-push-status]").forEach((node) => {
    node.textContent = message;
    if (message) node.removeAttribute("hidden");
    else node.setAttribute("hidden", "");
  });
}

export function vapidKeyBytes(publicKey: string): Uint8Array {
  const padded = publicKey.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function bytesToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return "";
  const bytes = new Uint8Array(buffer);
  let bin = "";
  for (const byte of bytes) bin += String.fromCharCode(byte);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function turnPushOn(
  client: PushClient,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const permission = client.permission === "granted" ? "granted" : await client.requestPermission();
  if (permission !== "granted") return { ok: false, message: PUSH_DENIED_MESSAGE };
  const config = await client.fetchImpl("/api/push/config", { credentials: "include" });
  const body = await config.json();
  if (!config.ok || !body.enabled || !body.publicKey) {
    return { ok: false, message: "Push alerts are off until this universe has push keys." };
  }
  const sub = await client.subscribe(vapidKeyBytes(body.publicKey));
  const saved = await client.fetchImpl("/api/push/subscribe", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }),
  });
  if (!saved.ok) {
    try {
      await sub.unsubscribe();
    } catch {
      /* the server row was not saved */
    }
    const err = await saved.json().catch(() => ({ error: "" }));
    return { ok: false, message: err.error || "Could not save this device." };
  }
  client.storage.setItem(PUSH_STORAGE_KEY, "1");
  client.storage.setItem(PUSH_ENDPOINT_KEY, sub.endpoint);
  return { ok: true };
}

export async function turnPushOff(client: PushClient): Promise<void> {
  const endpoint = client.storage.getItem(PUSH_ENDPOINT_KEY);
  try {
    await client.unsubscribe();
  } catch {
    /* still delete the server row */
  }
  if (endpoint) {
    await client.fetchImpl("/api/push/unsubscribe", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint }),
    });
  }
  client.storage.setItem(PUSH_STORAGE_KEY, "0");
  client.storage.removeItem(PUSH_ENDPOINT_KEY);
}

/** Clears this device before logout. Returns the endpoint so logout can drop that row. */
export async function clearPushDevice(client: PushClient): Promise<string | null> {
  const endpoint = client.storage.getItem(PUSH_ENDPOINT_KEY);
  await turnPushOff(client);
  return endpoint;
}

function memoryStorage(): PushStorage {
  const bag = new Map<string, string>();
  return {
    getItem: (key) => bag.get(key) ?? null,
    setItem: (key, value) => bag.set(key, value),
    removeItem: (key) => bag.delete(key),
  };
}

export function browserPushClient(): PushClient {
  const storage = browserStorage() ?? memoryStorage();
  return {
    permission: typeof Notification === "undefined" ? "default" : Notification.permission,
    requestPermission: () => Notification.requestPermission(),
    subscribe: async (key) => {
      const reg = await navigator.serviceWorker.ready;
      const applicationServerKey = new ArrayBuffer(key.byteLength);
      new Uint8Array(applicationServerKey).set(key);
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      return {
        endpoint: sub.endpoint,
        p256dh: bytesToBase64Url(sub.getKey("p256dh")),
        auth: bytesToBase64Url(sub.getKey("auth")),
        unsubscribe: () => sub.unsubscribe().then(() => undefined),
      };
    },
    unsubscribe: async () => {
      if (!navigator.serviceWorker) return;
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) return;
      const sub = await reg.pushManager.getSubscription();
      if (sub) await sub.unsubscribe();
    },
    fetchImpl: async (url, init) => {
      const response = await fetch(url, init);
      return {
        ok: response.ok,
        status: response.status,
        json: () => response.json() as Promise<{ enabled?: boolean; publicKey?: string | null; error?: string }>,
      };
    },
    storage,
  };
}

let pushBusy = false;

export async function handlePushToggle(root: ParentNode): Promise<void> {
  if (pushBusy) return;
  pushBusy = true;
  try {
    const client = browserPushClient();
    if (readPushEnabled(client.storage)) {
      await turnPushOff(client);
      root.querySelectorAll<HTMLElement>("[data-push-toggle]").forEach((button) => paintPushToggle(button, false));
      showPushStatus(root, "");
      return;
    }
    const result = await turnPushOn(client);
    root.querySelectorAll<HTMLElement>("[data-push-toggle]").forEach((button) => paintPushToggle(button, result.ok));
    showPushStatus(root, result.ok ? "" : result.message);
  } finally {
    pushBusy = false;
  }
}
