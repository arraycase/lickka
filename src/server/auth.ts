import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { config } from "../config.js";
import { dbTokenStore, hashToken, looksLikePersonalToken, type TokenStore } from "./tokens.js";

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

/** How the caller proved who they are: Google sign-in, a personal token, the shared API token, or nothing (open mode). */
export type AuthVia = "google" | "personal-token" | "api-token" | "open";
export type AuthResult = { ok: true; via: AuthVia; user?: SignedInUser } | { ok: false; status: 401 | 403; error: string };

/**
 * Checks a bearer credential: the shared API token, a Google sign-in from an allowed email,
 * or a personal token made by an allowed Google user (it stops working if they leave the list).
 */
export async function authorize(token: string, keys?: JWTVerifyGetKey, tokens: TokenStore = dbTokenStore): Promise<AuthResult> {
  const { apiToken } = config.server;
  if (!apiToken && !googleSignInEnabled()) return { ok: true, via: "open" };
  if (apiToken && token === apiToken) return { ok: true, via: "api-token" };
  if (googleSignInEnabled() && looksLikePersonalToken(token)) {
    const found = await tokens.find(hashToken(token));
    if (!found) return { ok: false, status: 401, error: "This access token is not valid or was revoked" };
    if (!isAllowedEmail(found.email)) return { ok: false, status: 403, error: `${found.email} is no longer allowed to use this library` };
    await tokens.touch(found.id).catch(() => {});
    return { ok: true, via: "personal-token", user: { uid: found.email, email: found.email } };
  }
  if (googleSignInEnabled()) {
    const user = await verifyFirebaseIdToken(token, config.auth.firebase.projectId, keys);
    if (user) {
      if (isAllowedEmail(user.email)) return { ok: true, via: "google", user };
      return { ok: false, status: 403, error: `${user.email} is not allowed to use this library` };
    }
  }
  return { ok: false, status: 401, error: "unauthorized" };
}
