# Real-phone install checklist

Physical iPhone and Android installation is **UNVERIFIED**.

Playwright, a desktop browser, a phone-sized viewport, and the screenshots from `scripts/pwa-smoke.mjs` do not complete this list. Do not mark a physical install passed from those. This stays UNVERIFIED until Micah, or a BrowserStack Live session Micah starts, does the steps below on a real phone and records the three proofs.

Starhold is not a store app. It needs a connection to play. The live site is https://starhold.stumpysgarage.workers.dev

Use an existing commander when you are checking that the save survived. Do not create a second account for that check.

## What to record

Record all three. A note with the exact words is enough; a photo or screen recording is better.

1. **Standalone launch.** The home screen icon opens Starhold without the Safari or Chrome address bar.
2. **Offline note text.** With the radio or Wi-Fi off, the page shows: `You're offline. Starhold is not playable offline, and orders are not queued on this device.`
3. **Icon present.** The home screen shows the Starhold icon, not a blank or generic shortcut.

Also write the date, phone model, OS version, and browser. After you turn the connection back on, the same commander name is still signed in, and the page says `Back online. Nothing was replayed while the connection was down.` Orders from the offline period are not sent.

## iPhone Safari

Chrome on iPhone does not install this app. Use Safari.

1. Open https://starhold.stumpysgarage.workers.dev in Safari.
2. Sign in as the commander you want to keep.
3. Tap the Share button.
4. Tap **Add to Home Screen**.
5. Confirm the name is Starhold and the icon preview is visible. Tap Add.
6. Leave Safari. Tap the new Starhold icon on the home screen.
7. Record standalone launch and that the icon is on the home screen.
8. Turn on airplane mode. Record the offline note text, exactly.
9. Turn airplane mode off. Record the back-online line and that the commander name did not change.

The in-app note, when Safari is not already installed to the home screen, says: `iPhone: open the Share menu, then tap Add to Home Screen.` There is no Install button on iPhone.

## Android Chrome

Use Chrome. The in-app **Install app** button appears only after Chrome fires its install prompt. If that button is not there, use the browser menu.

1. Open https://starhold.stumpysgarage.workers.dev in Chrome.
2. Sign in as the commander you want to keep.
3. Install with either path:
   - Tap **Install app** in the page note when Chrome shows it, or
   - Open the Chrome menu and tap **Install app** or **Add to Home screen**.
4. Confirm the icon preview, then confirm the install.
5. Open Starhold from the home screen icon, not from the Chrome tab.
6. Record standalone launch (no Chrome address bar) and that the icon is on the home screen.
7. Turn on airplane mode. Record the offline note text, exactly.
8. Turn airplane mode off. Record the back-online line and that the commander name did not change.

## Result

| Check | iPhone Safari | Android Chrome |
| --- | --- | --- |
| Standalone launch | UNVERIFIED | UNVERIFIED |
| Offline note text | UNVERIFIED | UNVERIFIED |
| Icon present | UNVERIFIED | UNVERIFIED |
| Same commander after reconnect | UNVERIFIED | UNVERIFIED |

Status: **UNVERIFIED**. No physical install has been recorded for this build.

## Push alerts

Physical push delivery is **UNVERIFIED**. Playwright and a desktop browser do not complete this list. Do not mark it passed from those.

Use a commander you already have. Leave the switch off on any device you are not testing. The universe must have `VAPID_PRIVATE_JWK`, `VAPID_PUBLIC_KEY`, and, if Micah set one, `VAPID_SUBJECT`.

### iPhone Home Screen app

Web Push on iPhone works only from the Home Screen icon (iOS 16.4 or later), not from a Safari tab. The tab should show the unsupported note and no switch.

1. Open Starhold from the Home Screen icon and sign in.
2. Turn **Push alerts** on. Allow notifications when iOS asks.
3. From another commander, launch a raid at one of this commander's planets. Record a lock-screen alert with the planet name and arrival, and no attacker name or ship counts.
4. Bring one of this commander's own fleets home. Record a "fleet returned" alert with no hull list.
5. Finish a combat that writes this commander a report. Record a "combat report" alert.
6. Tap each alert. It should open Starhold.
7. Turn **Push alerts** off. A later raid should not alert this device.

### Android Chrome

1. Open https://starhold.stumpysgarage.workers.dev in Chrome and sign in. Installing to the home screen is optional.
2. Turn **Push alerts** on and allow notifications.
3. Repeat the three alerts: inbound raid, fleet home, combat report.
4. Tap each one and confirm Starhold opens.
5. Turn **Push alerts** off and confirm a later raid does not alert this device.

| Check | iPhone Home Screen | Android Chrome |
| --- | --- | --- |
| Turn on asks only after the tap | UNVERIFIED | UNVERIFIED |
| Inbound raid | UNVERIFIED | UNVERIFIED |
| Fleet returned | UNVERIFIED | UNVERIFIED |
| Combat report | UNVERIFIED | UNVERIFIED |
| Tap opens Starhold | UNVERIFIED | UNVERIFIED |
| Turn off stops alerts | UNVERIFIED | UNVERIFIED |

Status: **UNVERIFIED**. No physical push alert has been recorded for this build.
