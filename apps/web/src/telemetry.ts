import { setApiFailureReporter, setStatePollOkHandler, type ApiFailureContext } from "./api";

type PostHog = {
  init: (key: string, options: Record<string, unknown>) => void;
  capture: (event: string, properties?: Record<string, unknown>) => void;
  identify: (id: string, properties?: Record<string, unknown>) => void;
  captureException: (error: unknown, props?: Record<string, unknown>) => void;
};

type SentryEventLike = {
  exception?: { values?: Array<{ value?: string }> };
};

export type SentryHint = {
  level: "warning" | "error";
  tags: Record<string, string>;
  fingerprint: string[];
};

export interface SentryLike {
  init: (options: {
    dsn: string;
    sampleRate: number;
    tracesSampleRate: number;
    beforeSend: (event: SentryEventLike) => SentryEventLike | null;
  }) => void;
  captureException: (err: unknown, hint?: SentryHint) => unknown;
}

export interface TelemetryWindow {
  addEventListener: (
    type: string,
    listener: (event: unknown) => void,
    options?: boolean | AddEventListenerOptions,
  ) => void;
  removeEventListener: (
    type: string,
    listener: (event: unknown) => void,
    options?: boolean | EventListenerOptions,
  ) => void;
  setTimeout: (cb: () => void, ms: number) => number;
  clearTimeout: (id: number) => void;
  requestIdleCallback?: (cb: () => void, options?: { timeout?: number }) => number;
  cancelIdleCallback?: (id: number) => void;
}

export interface TelemetryDocument {
  readyState: string;
}

export interface TelemetryInitOptions {
  dsn?: string;
  posthogKey?: string;
  loadSentry?: () => Promise<SentryLike>;
  win?: TelemetryWindow | null;
  doc?: TelemetryDocument | null;
}

export const MAX_EARLY_ERRORS = 20;
const SENTRY_IDLE_TIMEOUT_MS = 2000;
const SENTRY_FALLBACK_DELAY_MS = 1000;

type QueuedError = {
  err: unknown;
  hint?: SentryHint;
};

let posthog: PostHog | null = null;
let sentryReady = false;
let sentryModule: SentryLike | null = null;
let sentryLoadStarted = false;
let sentryDisabled = false;
let statePollFailures = 0;
let earlyErrors: QueuedError[] = [];
let cleanupSentryListeners: (() => void) | null = null;
let cleanupSentrySchedule: (() => void) | null = null;

let testSentry: ((err: unknown, hint: SentryHint) => void) | null = null;
let testPosthogException: ((err: unknown, props: Record<string, unknown>) => void) | null = null;

export function setTelemetrySinkForTests(
  sink: {
    sentry?: ((err: unknown, hint: SentryHint) => void) | null;
    posthogException?: ((err: unknown, props: Record<string, unknown>) => void) | null;
  } | null,
): void {
  testSentry = sink?.sentry ?? null;
  testPosthogException = sink?.posthogException ?? null;
}

export function resetFailureStateForTests(): void {
  statePollFailures = 0;
  earlyErrors = [];
}

export function resetTelemetryForTests(): void {
  cleanupSentryListeners?.();
  cleanupSentryListeners = null;
  cleanupSentrySchedule?.();
  cleanupSentrySchedule = null;
  sentryReady = false;
  sentryModule = null;
  sentryLoadStarted = false;
  sentryDisabled = false;
  posthog = null;
  testSentry = null;
  testPosthogException = null;
  resetFailureStateForTests();
}

function enqueueEarlyError(entry: QueuedError): void {
  if (sentryDisabled || sentryReady) return;
  // Cap at MAX_EARLY_ERRORS so a boot error storm cannot grow unbounded; keep earliest root-cause errors.
  if (earlyErrors.length < MAX_EARLY_ERRORS) {
    earlyErrors.push(entry);
  }
}

function flushEarlyErrors(Sentry: SentryLike): void {
  if (earlyErrors.length === 0) return;
  const pending = earlyErrors;
  earlyErrors = [];
  for (const item of pending) {
    if (item.hint) Sentry.captureException(item.err, item.hint);
    else Sentry.captureException(item.err);
  }
}

function errorFromErrorEvent(event: unknown): unknown {
  if (event && typeof event === "object") {
    const rec = event as { error?: unknown; message?: unknown };
    if (rec.error !== undefined && rec.error !== null) return rec.error;
    if (typeof rec.message === "string" && rec.message.length > 0) {
      return new Error(rec.message);
    }
  }
  return new Error("Uncaught window error");
}

function errorFromRejectionEvent(event: unknown): unknown {
  if (event && typeof event === "object" && "reason" in event) {
    const reason = (event as { reason?: unknown }).reason;
    if (reason !== undefined && reason !== null) return reason;
  }
  return new Error("Unhandled promise rejection");
}

function installEarlyErrorListeners(win: TelemetryWindow): () => void {
  const onError = (event: unknown) => {
    enqueueEarlyError({ err: errorFromErrorEvent(event) });
  };
  const onRejection = (event: unknown) => {
    enqueueEarlyError({ err: errorFromRejectionEvent(event) });
  };
  win.addEventListener("error", onError);
  win.addEventListener("unhandledrejection", onRejection);
  return () => {
    win.removeEventListener("error", onError);
    win.removeEventListener("unhandledrejection", onRejection);
  };
}

function scheduleDeferredSentry(
  win: TelemetryWindow,
  doc: TelemetryDocument | null | undefined,
  onTrigger: () => void,
): () => void {
  let done = false;
  let idleId: number | null = null;
  let timerId: number | null = null;
  let interactionTimerId: number | null = null;

  const cleanup = () => {
    win.removeEventListener("load", onLoad);
    win.removeEventListener("pointerdown", onInteract, true);
    win.removeEventListener("keydown", onInteract, true);
    if (idleId !== null && typeof win.cancelIdleCallback === "function") {
      win.cancelIdleCallback(idleId);
      idleId = null;
    }
    if (timerId !== null) {
      win.clearTimeout(timerId);
      timerId = null;
    }
    if (interactionTimerId !== null) {
      win.clearTimeout(interactionTimerId);
      interactionTimerId = null;
    }
  };

  const fire = () => {
    if (done) return;
    done = true;
    cleanup();
    onTrigger();
  };

  const scheduleIdle = () => {
    if (done) return;
    if (typeof win.requestIdleCallback === "function") {
      idleId = win.requestIdleCallback(fire, { timeout: SENTRY_IDLE_TIMEOUT_MS });
    } else {
      timerId = win.setTimeout(fire, SENTRY_FALLBACK_DELAY_MS);
    }
  };

  const onLoad = () => {
    scheduleIdle();
  };

  const onInteract = () => {
    if (done || interactionTimerId !== null) return;
    interactionTimerId = win.setTimeout(fire, 0);
  };

  win.addEventListener("pointerdown", onInteract, { once: true, capture: true, passive: true });
  win.addEventListener("keydown", onInteract, { once: true, capture: true, passive: true });

  if (doc?.readyState === "complete") {
    scheduleIdle();
  } else {
    win.addEventListener("load", onLoad, { once: true });
  }

  return cleanup;
}

async function startSentry(dsn: string, loadSentry: () => Promise<SentryLike>): Promise<void> {
  if (sentryLoadStarted || sentryReady) return;
  sentryLoadStarted = true;
  try {
    const Sentry = await loadSentry();
    // Remove temporary listeners right before Sentry.init installs its global handlers.
    cleanupSentryListeners?.();
    cleanupSentryListeners = null;
    Sentry.init({
      dsn,
      sampleRate: 1,
      tracesSampleRate: 0.05,
      beforeSend(event) {
        const message = event.exception?.values?.[0]?.value ?? "";
        if (message.includes("@")) return null;
        return event;
      },
    });
    sentryModule = Sentry;
    sentryReady = true;
    flushEarlyErrors(Sentry);
  } catch {
    sentryLoadStarted = false;
  }
}

function scrub(message: string): string {
  if (message.includes("@")) return "Request failed.";
  return message.slice(0, 200);
}

function stripQuery(path: string): string {
  const q = path.indexOf("?");
  const bare = q === -1 ? path : path.slice(0, q);
  try {
    if (bare.startsWith("http://") || bare.startsWith("https://")) {
      return new URL(bare).pathname;
    }
  } catch {
    /* keep bare */
  }
  return bare;
}

export interface FailurePlan {
  skip: boolean;
  safe: string;
  level: "warning" | "error";
  tags: Record<string, string>;
  fingerprint: string[];
}

/** Decide whether a failed call is worth a Sentry event, and how to tag it. */
export function planFailureReport(
  status: number,
  message: string,
  ctx?: ApiFailureContext,
): FailurePlan {
  const method = (ctx?.method ?? "GET").toUpperCase();
  const path = stripQuery(ctx?.path ?? "");
  const kind = ctx?.kind ?? (status === 0 ? "network" : "server");
  const tags: Record<string, string> = {
    api_status: String(status),
    api_path: path,
    api_method: method,
    api_kind: kind,
  };
  if (typeof ctx?.durationMs === "number") {
    tags.api_wait_ms = String(Math.round(ctx.durationMs));
  }
  const fingerprint = ["api", method, path, String(status), kind];
  const level: "warning" | "error" =
    kind === "busy" || kind === "overload" || kind === "network" || kind === "timeout"
      ? "warning"
      : "error";
  const safe = scrub(message);
  if (ctx?.wasHidden) {
    return { skip: true, safe, level, tags, fingerprint };
  }
  if (status !== 0 && status < 500) {
    return { skip: true, safe, level, tags, fingerprint };
  }
  if (method === "GET" && path === "/api/state") {
    statePollFailures += 1;
    if (statePollFailures < 3) {
      return { skip: true, safe, level, tags, fingerprint };
    }
  }
  return { skip: false, safe, level, tags, fingerprint };
}

export async function reportFailure(
  status: number,
  message: string,
  ctx?: ApiFailureContext,
): Promise<void> {
  const plan = planFailureReport(status, message, ctx);
  if (plan.skip) return;
  const err = new Error(plan.safe);
  const hint: SentryHint = {
    level: plan.level,
    tags: plan.tags,
    fingerprint: plan.fingerprint,
  };
  if (testSentry) testSentry(err, hint);
  else if (sentryReady && sentryModule) {
    sentryModule.captureException(err, hint);
  } else {
    enqueueEarlyError({ err, hint });
  }
  const props = {
    ...plan.tags,
    level: plan.level,
    $exception_fingerprint: plan.fingerprint.join(":"),
  };
  if (testPosthogException) testPosthogException(err, props);
  else posthog?.captureException(err, props);
}

setStatePollOkHandler(() => {
  statePollFailures = 0;
});

/** Pageviews and a few game events. No-ops when the keys are unset. */
export async function initTelemetry(options?: TelemetryInitOptions): Promise<void> {
  setApiFailureReporter((status, message, ctx) => {
    void reportFailure(status, message, ctx);
  });

  const dsn =
    options?.dsn ??
    (typeof __STARHOLD_SENTRY_DSN__ !== "undefined" ? __STARHOLD_SENTRY_DSN__ : "");
  const win =
    options?.win !== undefined
      ? options.win
      : typeof window !== "undefined"
        ? (window as unknown as TelemetryWindow)
        : null;
  const doc =
    options?.doc !== undefined
      ? options.doc
      : typeof document !== "undefined"
        ? document
        : null;

  if (dsn && win) {
    sentryDisabled = false;
    if (!cleanupSentryListeners && !sentryReady) {
      cleanupSentryListeners = installEarlyErrorListeners(win);
    }
    if (!cleanupSentrySchedule && !sentryLoadStarted && !sentryReady) {
      const loadSentry =
        options?.loadSentry ??
        (() => import("@sentry/browser") as unknown as Promise<SentryLike>);
      cleanupSentrySchedule = scheduleDeferredSentry(win, doc, () => {
        cleanupSentrySchedule = null;
        void startSentry(dsn, loadSentry);
      });
    }
  } else {
    sentryDisabled = true;
    earlyErrors = [];
    cleanupSentryListeners?.();
    cleanupSentryListeners = null;
    cleanupSentrySchedule?.();
    cleanupSentrySchedule = null;
  }

  const key =
    options?.posthogKey ??
    (typeof __STARHOLD_POSTHOG_KEY__ !== "undefined" ? __STARHOLD_POSTHOG_KEY__ : "");
  if (key && typeof window !== "undefined") {
    const mod = await import("posthog-js");
    const client = mod.default;
    client.init(key, {
      api_host: "https://us.i.posthog.com",
      ui_host: "https://us.posthog.com",
      capture_pageview: "history_change",
      autocapture: false,
      disable_session_recording: true,
      persistence: "localStorage",
      person_profiles: "identified_only",
      before_send(event) {
        if (!event) return null;
        const current = event.properties?.$current_url;
        if (typeof current === "string") {
          try {
            const url = new URL(current);
            url.search = "";
            event.properties.$current_url = url.toString();
          } catch {
            /* keep the original */
          }
        }
        return event;
      },
    });
    posthog = client;
  }
}

export function identifyCommander(username: string): void {
  if (!username) return;
  posthog?.identify(username, { username });
}

export function captureGameEvent(
  name: "login" | "build_start" | "research_start" | "fleet_send",
  props?: Record<string, string | number | boolean>,
): void {
  posthog?.capture(name, props);
}
