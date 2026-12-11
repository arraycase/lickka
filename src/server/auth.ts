import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { config } from "../config.js";

/** Google's public keys for Firebase Authentication ID tokens. Cached and rotated by jose. */
const FIREBASE_KEYS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
let remoteKeys: JWTVerifyGetKey | null = null;
const firebaseKeys = () => (remoteKeys ??= createRemoteJWKSet(new URL(FIREBASE_KEYS_URL)));

export interface SignedInUser {
  uid: string;
  email: string;
  name?: string;
}

/**
 * Verifies a Firebase ID token (signature, issuer, audience, expiry) and returns the user, or null.
 * Only accounts with a verified email count: that is what the allow-list matches.
 */
export async function verifyFirebaseIdToken(
  token: string,
  projectId: string,
  keys: JWTVerifyGetKey = firebaseKeys(),
): Promise<SignedInUser | null> {
  if (!token || !projectId || token.split(".").length !== 3) return null;
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      algorithms: ["RS256"],
    });
    if (!payload.sub || typeof payload.email !== "string" || payload.email_verified !== true) return null;
    return { uid: payload.sub, email: payload.email.toLowerCase(), name: typeof payload.name === "string" ? payload.name : undefined };
  } catch {
    return null;
  }
}

/** True when the email is listed, or its domain is listed as "@domain". */
export function isAllowedEmail(email: string, allowed: string[] = config.auth.allowedEmails) {
  const e = email.trim().toLowerCase();
  const domain = e.slice(e.lastIndexOf("@"));
  return allowed.some((a) => a === e || (a.startsWith("@") && a === domain));
}

export const googleSignInEnabled = () => Boolean(config.auth.firebase.projectId);

/** What the web app needs to show the right sign-in screen. Everything here is public. */
export function authInfo() {
  const f = config.auth.firebase;
  return {
    mode: googleSignInEnabled() ? ("google" as const) : config.server.apiToken ? ("token" as const) : ("none" as const),
    firebase: googleSignInEnabled() ? { apiKey: f.apiKey, authDomain: f.authDomain, projectId: f.projectId, appId: f.appId } : null,
  };
}

export type AuthResult = { ok: true; user?: SignedInUser } | { ok: false; status: 401 | 403; error: string };

/** Checks a bearer credential: the API token, or a Google sign-in from an allowed email. */
export async function authorize(token: string, keys?: JWTVerifyGetKey): Promise<AuthResult> {
  const { apiToken } = config.server;
  if (!apiToken && !googleSignInEnabled()) return { ok: true };
  if (apiToken && token === apiToken) return { ok: true };
  if (googleSignInEnabled()) {
    const user = await verifyFirebaseIdToken(token, config.auth.firebase.projectId, keys);
    if (user) {
      if (isAllowedEmail(user.email)) return { ok: true, user };
      return { ok: false, status: 403, error: `${user.email} is not allowed to use this library` };
    }
  }
  return { ok: false, status: 401, error: "unauthorized" };
}
