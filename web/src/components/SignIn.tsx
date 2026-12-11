import { useState } from "react";
import { signInWithGoogle, signOut, type AuthState } from "../auth";

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** Full-page screen shown in Google sign-in mode until an allowed account is signed in. */
export function SignInScreen({ auth, onUseToken }: { auth: AuthState; onUseToken: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const denied = auth.denied && auth.user;

  return (
    <div className="flex min-h-screen items-center justify-center px-6">
      <div className="w-full max-w-[360px] text-center">
        <img src="/logo.png" alt="" width={72} height={72} className="mx-auto h-[72px] w-[72px]" />
        <h1 className="mt-5 text-[22px] font-semibold tracking-tight">Design Library</h1>
        {denied ? (
          <>
            <p className="mt-2 text-[14px] text-muted">
              <span className="text-ink">{auth.user!.email}</span> doesn't have access to this library. Ask the owner to add it, or use
              another account.
            </p>
            <button
              onClick={async () => {
                await signOut();
                await signInWithGoogle().catch((e) => setError(String(e?.message ?? e)));
              }}
              className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-full border border-line-2 bg-white text-[14px] font-medium hover:bg-hover"
            >
              <GoogleMark /> Use another Google account
            </button>
          </>
        ) : (
          <>
            <p className="mt-2 text-[14px] text-muted">Sign in to see your team's references.</p>
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await signInWithGoogle();
                } catch (e) {
                  setError((e as Error).message || "Sign-in failed");
                } finally {
                  setBusy(false);
                }
              }}
              className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-full border border-line-2 bg-white text-[14px] font-medium hover:bg-hover disabled:opacity-60"
            >
              <GoogleMark /> {busy ? "Signing in…" : "Continue with Google"}
            </button>
          </>
        )}
        {error && <p className="mt-3 text-[13px] text-[#c2272d]">{error}</p>}
        <button onClick={onUseToken} className="mt-6 text-[12px] text-faint hover:text-ink">
          Use an access token instead
        </button>
      </div>
    </div>
  );
}
