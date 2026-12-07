export interface VapidMaterial {
  privateJwk: JsonWebKey;
  publicKey: string;
  subject?: string;
}

const jwtCache = new Map<string, { token: string; exp: number }>();

export function resetVapidCacheForTests(): void {
  jwtCache.clear();
}

export function readVapidMaterial(): VapidMaterial | null {
  const raw = process.env.VAPID_PRIVATE_JWK;
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  if (!raw || !publicKey) return null;
  try {
    const privateJwk = JSON.parse(raw) as JsonWebKey;
    if (privateJwk.kty !== "EC" || privateJwk.crv !== "P-256" || !privateJwk.d) return null;
    const subject = process.env.VAPID_SUBJECT?.trim();
    return { privateJwk, publicKey, subject: subject || undefined };
  } catch {
    return null;
  }
}

function b64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

export async function vapidJwt(audience: string, material: VapidMaterial, nowSec = Math.floor(Date.now() / 1000)): Promise<string> {
  const cached = jwtCache.get(audience);
  if (cached && cached.exp - nowSec > 60) return cached.token;
  const key = await crypto.subtle.importKey(
    "jwk",
    material.privateJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const header = b64url(new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims: { aud: string; exp: number; sub?: string } = {
    aud: audience,
    exp: nowSec + 12 * 60 * 60,
  };
  if (material.subject) claims.sub = material.subject;
  const payload = b64url(new TextEncoder().encode(JSON.stringify(claims)));
  const signed = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  const token = `${header}.${payload}.${b64url(new Uint8Array(signed))}`;
  jwtCache.set(audience, { token, exp: claims.exp });
  return token;
}

export function pushServiceOrigin(endpoint: string): string | null {
  try {
    return new URL(endpoint).origin;
  } catch {
    return null;
  }
}
