/**
 * Sign-in state for the web app. The server says which mode it runs in (/api/auth):
 * - "none":   local mode, no sign-in
 * - "token":  API_TOKEN only (entered once per browser)
 * - "google": Sign in with Google (Firebase Authentication); the API token still works
 * Firebase is only loaded in "google" mode.
 */
import { useSyncExternalStore } from "react";
import type { Auth, User } from "firebase/auth";

export type AuthMode = "none" | "token" | "google";
interface FirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

export interface AuthState {
  /** "loading" until the mode and the signed-in user (if any) are known. */
  status: "loading" | "ready";
  mode: AuthMode;
  user: { email: string; name: string | null; photo: string | null } | null;
  /** Set when the server refused a signed-in account (not on the allow-list). */
  denied: string | null;
}

let state: AuthState = { status: "loading", mode: "none", user: null, denied: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<AuthState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
export const useAuth = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  );

let auth: Auth | null = null;
let currentUser: User | null = null;

async function init() {
  let info: { mode: AuthMode; firebase: FirebaseConfig | null } = { mode: "none", firebase: null };
  try {
    const res = await fetch("/api/auth");
    if (res.ok) info = await res.json();
  } catch {
    /* offline or old server: behave as before */
  }
  if (info.mode !== "google" || !info.firebase) return set({ status: "ready", mode: info.mode });

  const [{ initializeApp }, fa] = await Promise.all([import("firebase/app"), import("firebase/auth")]);
  auth = fa.getAuth(initializeApp(info.firebase));
  fa.onAuthStateChanged(auth, (u) => {
    currentUser = u;
    set({
      status: "ready",
      mode: "google",
      denied: null,
      user: u ? { email: u.email ?? "", name: u.displayName, photo: u.photoURL } : null,
    });
  });
}
const ready = init();

/** Bearer credential for API calls: the Google sign-in, else a saved API token. */
export async function authHeader(savedToken: string): Promise<string> {
  await ready;
  if (currentUser) return `Bearer ${await currentUser.getIdToken()}`;
  return savedToken ? `Bearer ${savedToken}` : "";
}

export async function signInWithGoogle() {
  await ready;
  if (!auth) return;
  const fa = await import("firebase/auth");
  const provider = new fa.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    await fa.signInWithPopup(auth, provider);
  } catch (e) {
    const code = (e as { code?: string }).code ?? "";
    // Popup blocked (some mobile browsers): fall back to a full-page redirect.
    if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment")
      return fa.signInWithRedirect(auth, provider);
    if (code !== "auth/popup-closed-by-user" && code !== "auth/cancelled-popup-request") throw e;
  }
}

export async function signOut() {
  await ready;
  if (auth) await (await import("firebase/auth")).signOut(auth);
}

/** Called when the server answers 403 for the signed-in account. */
export function markDenied(message: string) {
  if (state.mode === "google" && state.user) set({ denied: message });
}
