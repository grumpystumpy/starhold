import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  PUSH_DENIED_MESSAGE,
  PUSH_ENDPOINT_KEY,
  PUSH_STORAGE_KEY,
  phonePushSettingsHtml,
  pushSettingsHtml,
  pushSupported,
  turnPushOff,
  turnPushOn,
  vapidKeyBytes,
  type PushClient,
  type PushStorage,
} from "./push-alerts.js";

function memoryStorage(seed: Record<string, string> = {}): PushStorage {
  const bag = new Map(Object.entries(seed));
  return {
    getItem: (key) => bag.get(key) ?? null,
    setItem: (key, value) => {
      bag.set(key, value);
    },
    removeItem: (key) => {
      bag.delete(key);
    },
  };
}

function client(overrides: Partial<PushClient> = {}): PushClient & { calls: string[] } {
  const calls: string[] = [];
  const storage = overrides.storage ?? memoryStorage();
  return {
    calls,
    permission: "default",
    requestPermission: async () => {
      calls.push("permission");
      return "granted";
    },
    subscribe: async () => {
      calls.push("subscribe");
      return {
        endpoint: "https://push.example/device-1",
        p256dh: "aaaaaaaa",
        auth: "bbbbbbbb",
        unsubscribe: async () => {
          calls.push("unsub-browser");
        },
      };
    },
    unsubscribe: async () => {
      calls.push("unsub-browser");
    },
    fetchImpl: async (url) => {
      calls.push(url);
      if (url === "/api/push/config") {
        return { ok: true, status: 200, json: async () => ({ enabled: true, publicKey: "B".repeat(80) }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
    storage,
    ...overrides,
  };
}

describe("B7-87 push switch", () => {
  it("B7-87 stays off and does not ask permission until the switch is tapped", async () => {
    const html = pushSettingsHtml({ supported: true, enabled: false });
    assert.match(html, /data-testid="push-toggle"/);
    assert.match(html, /Push alerts off/);
    assert.match(html, /aria-pressed="false"/);
    assert.doesNotMatch(html, /Settings/);
    const phone = phonePushSettingsHtml({ supported: true, enabled: false });
    assert.match(phone, /data-testid="phone-push-toggle"/);
    assert.match(phone, /data-push-toggle/);
    assert.doesNotMatch(phone, /data-testid="push-toggle"/);
    const probe = client();
    assert.equal(probe.calls.includes("permission"), false);
    assert.equal(probe.calls.includes("subscribe"), false);
    const turned = await turnPushOn(probe);
    assert.equal(turned.ok, true);
    assert.deepEqual(probe.calls.slice(0, 2), ["permission", "/api/push/config"]);
    assert.equal(probe.calls.includes("subscribe"), true);
    assert.equal(probe.storage.getItem(PUSH_STORAGE_KEY), "1");
    assert.equal(probe.storage.getItem(PUSH_ENDPOINT_KEY), "https://push.example/device-1");
  });

  it("B7-87 shows the unsupported note and no switch", () => {
    assert.equal(
      pushSupported({
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
        touchPoints: 5,
        standalone: false,
        hasNotification: true,
        hasPushManager: true,
        hasServiceWorker: true,
      }),
      false,
    );
    assert.equal(
      pushSupported({
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
        touchPoints: 5,
        standalone: true,
        hasNotification: true,
        hasPushManager: true,
        hasServiceWorker: true,
      }),
      true,
    );
    const html = pushSettingsHtml({ supported: false });
    assert.match(html, /data-testid="push-unsupported"/);
    assert.match(html, /Home Screen app/);
    assert.doesNotMatch(html, /data-testid="push-toggle"/);
    const phone = phonePushSettingsHtml();
    assert.match(phone, /data-testid="phone-push-unsupported"/);
    assert.doesNotMatch(phone, /data-push-toggle/);
  });

  it("B7-87 turning the switch off unsubscribes the browser and the server row", async () => {
    const storage = memoryStorage({
      [PUSH_STORAGE_KEY]: "1",
      [PUSH_ENDPOINT_KEY]: "https://push.example/device-1",
    });
    const probe = client({ storage, permission: "granted" });
    await turnPushOff(probe);
    assert.equal(probe.calls.includes("unsub-browser"), true);
    assert.equal(probe.calls.includes("/api/push/unsubscribe"), true);
    assert.equal(probe.storage.getItem(PUSH_STORAGE_KEY), "0");
    assert.equal(probe.storage.getItem(PUSH_ENDPOINT_KEY), null);
  });

  it("B7-87 explains a denied permission and does not subscribe", async () => {
    const probe = client({
      requestPermission: async () => "denied",
    });
    const turned = await turnPushOn(probe);
    assert.equal(turned.ok, false);
    if (!turned.ok) assert.equal(turned.message, PUSH_DENIED_MESSAGE);
    assert.equal(probe.calls.includes("subscribe"), false);
    assert.equal(probe.storage.getItem(PUSH_STORAGE_KEY), null);
  });

  it("B7-87 wires the click handler to the push switch", () => {
    const source = readFileSync(fileURLToPath(new URL("./main-handlers-click.ts", import.meta.url)), "utf8");
    assert.match(source, /data-push-toggle/);
    assert.match(source, /handlePushToggle/);
    const bytes = vapidKeyBytes(Buffer.from([0x04, 1, 2, 3, 4, 5, 6, 7]).toString("base64url"));
    assert.equal(bytes[0], 0x04);
  });
});
