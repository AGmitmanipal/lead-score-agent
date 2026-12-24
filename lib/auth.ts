import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";

export const SESSION_COOKIE_NAME = "ls_session";

// Cache an ephemeral random secret in memory if SESSION_SECRET is unset (local dev only)
const globalForAuth = globalThis as unknown as { __lsSessionSecret?: string };

function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16 && !envSecret.includes("change-this-")) {
    return envSecret;
  }
  if (!globalForAuth.__lsSessionSecret) {
    globalForAuth.__lsSessionSecret = randomBytes(32).toString("hex");
  }
  return globalForAuth.__lsSessionSecret;
}

function signUserId(userId: string): string {
  return createHmac("sha256", getSessionSecret()).update(userId).digest("hex");
}

export function createSignedSessionToken(userId: string): string {
  const sig = signUserId(userId);
  return `${userId}.${sig}`;
}

export function verifySessionToken(token: string | undefined): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [userId, providedSig] = parts;
  if (!userId || !providedSig || !/^[a-zA-Z0-9_-]{8,64}$/.test(userId)) {
    return null;
  }

  const expectedSig = signUserId(userId);
  try {
    const a = Buffer.from(expectedSig, "hex");
    const b = Buffer.from(providedSig, "hex");
    if (a.length !== b.length || a.length === 0) return null;
    if (!timingSafeEqual(a, b)) return null;
    return userId;
  } catch {
    return null;
  }
}

export function generateUserId(): string {
  return `usr_${randomBytes(12).toString("hex")}`;
}

export async function getSessionUserId(options?: {
  createIfMissing?: boolean;
}): Promise<{ userId: string | null; isNew: boolean; token?: string }> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const verified = verifySessionToken(rawToken);

  if (verified) {
    return { userId: verified, isNew: false };
  }

  if (options?.createIfMissing) {
    const newId = generateUserId();
    const token = createSignedSessionToken(newId);
    return { userId: newId, isNew: true, token };
  }

  return { userId: null, isNew: false };
}

export function getSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30, // 30 days
  };
}
