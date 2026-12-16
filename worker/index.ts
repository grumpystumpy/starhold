/**
 * Cloudflare Workers entry. Static files come from the assets binding.
 * Every /api request reuses the Hono app and game rules; only storage,
 * the tick budget, and the password KDF differ from Vercel.
 */
import * as Sentry from "@sentry/cloudflare";
import { advanceUniverse, bindTickBudget, maintenanceTickBudget, npcJobBudget, requestTickBudget, tickPirates, workersTickBudget } from "@starhold/game";
import { app } from "../apps/server/src/app.js";
import { createD1Store, type D1Like } from "../apps/server/src/d1-store.js";
import {
  currentScope,
  runWithScope,
  setServerErrorReporter,
} from "../apps/server/src/request-context.js";
import { withUniverse } from "../apps/server/src/store.js";
import { withStaticCache } from "../apps/server/src/static-cache.js";

bindTickBudget(() => currentScope()?.budget);

const STRING_VARS = [
  "SESSION_SECRET",
  "STARHOLD_UNIVERSE_NAME",
  "STARHOLD_UNIVERSE_SPEED",
  "STARHOLD_UNIVERSE_KEY",
  "STARHOLD_PASSWORD_KDF",
  "STARHOLD_RUNTIME",
  "STARHOLD_E2E",
  "ALLOW_E2E_HOOKS",
  "STARHOLD_CPU_PROFILE",
  "ALLOWED_ORIGINS",
  "APP_URL",
  "CLAIM_MAIL_URL",
  "SENTRY_DSN",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "DISCORD_CLIENT_ID",
  "DISCORD_CLIENT_SECRET",
  "OAUTH_MOCK",
  "EMAIL_PROVIDER",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "EMAIL_MOCK",
  "PUBLIC_URL",
  "VAPID_PRIVATE_JWK",
  "VAPID_PUBLIC_KEY",
  "VAPID_SUBJECT",
] as const;

export interface WorkerEnv {
  DB: D1Like;
  ASSETS: { fetch(input: Request): Promise<Response> };
  SESSION_SECRET?: string;
  STARHOLD_UNIVERSE_NAME?: string;
  STARHOLD_UNIVERSE_SPEED?: string;
  STARHOLD_UNIVERSE_KEY?: string;
  STARHOLD_PASSWORD_KDF?: string;
  STARHOLD_RUNTIME?: string;
  STARHOLD_E2E?: string;
  ALLOW_E2E_HOOKS?: string;
  STARHOLD_CPU_PROFILE?: string;
  ALLOWED_ORIGINS?: string;
  APP_URL?: string;
  CLAIM_MAIL_URL?: string;
  /** Public client key. Unset skips Sentry. Not a secret in git. */
  SENTRY_DSN?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  /** Test/e2e only. Refused on Workers unless STARHOLD_E2E=1. */
  OAUTH_MOCK?: string;
  /** `resend` turns on email password reset. Unset keeps the feature off. */
  EMAIL_PROVIDER?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  /** Test/e2e only. Refused on Workers unless STARHOLD_E2E=1. */
  EMAIL_MOCK?: string;
  /** Public origin used in reset links. Defaults to the workers host. */
  PUBLIC_URL?: string;
  /** ES256 JWK. Encrypted Worker secret. Missing disables push. */
  VAPID_PRIVATE_JWK?: string;
  /** Uncompressed P-256 public key, base64url. */
  VAPID_PUBLIC_KEY?: string;
  /** mailto: contact. Optional. Micah sets this. */
  VAPID_SUBJECT?: string;
}

function applyEnv(env: WorkerEnv): void {
  process.env.STARHOLD_RUNTIME = "workers";
  process.env.STARHOLD_PASSWORD_KDF ??= "pbkdf2";
  for (const key of STRING_VARS) {
    const value = env[key];
    if (typeof value === "string") process.env[key] = value;
  }
}

const worker = {
  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx?: { waitUntil(promise: Promise<unknown>): void },
  ): Promise<Response> {
    const url = new URL(request.url);
    const host = request.headers.get("host") ?? url.hostname;
    const hostname = host.split(":")[0].toLowerCase();
    if (hostname === "www.thestarhold.com") {
      const targetUrl = new URL(request.url);
      targetUrl.hostname = "thestarhold.com";
      targetUrl.protocol = "https:";
      targetUrl.port = "";
      return Response.redirect(targetUrl.toString(), 308);
    }
    if (!url.pathname.startsWith("/api")) {
      const asset = await env.ASSETS.fetch(request);
      return withStaticCache(asset, url.pathname);
    }
    if (!env.DB) {
      return Response.json(
        { error: "D1 binding DB is missing. Check wrangler.toml." },
        { status: 500 },
      );
    }
    applyEnv(env);
    if (env.SENTRY_DSN) {
      setServerErrorReporter((err) => {
        Sentry.captureException(err);
      });
    } else {
      setServerErrorReporter(null);
    }
    const store = createD1Store(env.DB);
    return runWithScope(
      {
        kv: store,
        db: env.DB,
        mode: "d1",
        method: request.method,
        budget: requestTickBudget(),
        cpuMs: 0,
      },
      async () => {
        const response = await app.fetch(request);
        const pending = currentScope()?.background;
        if (ctx && pending && pending.length > 0) ctx.waitUntil(Promise.all(pending));
        return response;
      },
    );
  },

  async scheduled(
    event: { cron?: string },
    env: WorkerEnv,
    ctx: { waitUntil(promise: Promise<unknown>): void },
  ): Promise<void> {
    if (!env.DB) return;
    applyEnv(env);
    const npc = event.cron === "*/10 * * * *";
    const scheduledAt = Date.now();
    const budgetStartedAt = performance.now();
    const store = createD1Store(env.DB);
    ctx.waitUntil(
      runWithScope(
        {
          kv: store,
          db: env.DB,
          mode: "d1",
          method: "POST",
          budget: npc ? npcJobBudget(budgetStartedAt) : maintenanceTickBudget(budgetStartedAt),
          cpuMs: 0,
        },
        () =>
          withUniverse((universe) => {
            if (npc) tickPirates(universe, scheduledAt);
            else advanceUniverse(universe, scheduledAt);
          }, npc ? { npc: true } : { maintenance: true }).then(async () => {
            const pending = currentScope()?.background;
            if (pending && pending.length > 0) await Promise.all(pending);
          }),
      ),
    );
  },
};

export default Sentry.withSentry(
  (env: WorkerEnv) =>
    env.SENTRY_DSN
      ? {
          dsn: env.SENTRY_DSN,
          tracesSampleRate: 0.05,
          sampleRate: 1,
        }
      : undefined,
  worker,
);
