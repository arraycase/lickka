import { useCallback, useEffect, useId, useRef, useState } from "react";
import { getToken } from "../api";
import { authHeader, signInWithGoogle, useAuth } from "../auth";
import { copy } from "../hooks";
import { Button, toast } from "./ui";

interface TokenInfo {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

/** Calls /api/tokens directly, so a refusal here shows as a message, not the sign-in screen. */
async function tokenApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const authorization = await authHeader(getToken());
  if (authorization) headers.set("authorization", authorization);
  if (init.body) headers.set("content-type", "application/json");
  const res = await fetch(path, { ...init, headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body as T;
}

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "Never";

/** Personal access tokens: made with your Google sign-in, for the browser extension, MCP clients and scripts. */
export function AccessTokens() {
  const auth = useAuth();
  const id = useId();
  const [tokens, setTokens] = useState<TokenInfo[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState("");
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<{ name: string; token: string } | null>(null);
  const freshRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  const googleUser = auth.mode === "google" && auth.user && !auth.denied;
  const load = useCallback(() => {
    tokenApi<{ tokens: TokenInfo[] }>("/api/tokens")
      .then((r) => (setTokens(r.tokens), setLoadError("")))
      .catch((e) => setLoadError(e.message));
  }, []);
  useEffect(() => {
    if (googleUser) load();
  }, [googleUser, load]);
  useEffect(() => {
    if (fresh) freshRef.current?.focus();
  }, [fresh]);

  if (auth.mode === "none") return null;

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-4">
      <div>
        <h2 id={`${id}-title`} className="text-[17px] font-semibold">
          Access tokens
        </h2>
        <p className="text-grey mt-1 text-[13px] leading-relaxed">
          Make a token for the Save to Design Library browser extension, an MCP client or a script. Each token acts as you, stops
          working if your account loses access, and can be revoked any time.
        </p>
      </div>

      {!googleUser ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-surface px-4 py-3 text-[13px]">
          <span className="flex-1">Tokens belong to a Google account. Sign in with Google to make your own.</span>
          <Button variant="outline" onClick={() => signInWithGoogle().catch((e) => toast((e as Error).message || "Sign-in failed"))}>
            Sign in with Google
          </Button>
        </div>
      ) : (
        <>
          <form
            noValidate
            className="flex flex-wrap items-start gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name.trim()) {
                setNameError("Give the token a name, such as where you'll use it.");
                nameRef.current?.focus();
                return;
              }
              setNameError("");
              setBusy(true);
              try {
                const made = await tokenApi<{ name: string; token: string }>("/api/tokens", { method: "POST", body: JSON.stringify({ name }) });
                setFresh({ name: made.name, token: made.token });
                setName("");
                load();
              } catch (err) {
                setNameError((err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className="min-w-[240px] flex-1">
              <label htmlFor={`${id}-name`} className="sr-only">
                Token name
              </label>
              <input
                ref={nameRef}
                id={`${id}-name`}
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={60}
                autoComplete="off"
                placeholder="Token name, e.g. Chrome on my laptop"
                aria-invalid={nameError ? true : undefined}
                aria-describedby={nameError ? `${id}-name-error` : undefined}
                className="glass-well h-9 w-full rounded-full px-4 text-[13px] placeholder:text-faint"
              />
              {nameError && (
                <p id={`${id}-name-error`} className="mt-1.5 px-1 text-[13px] text-red-700">
                  {nameError}
                </p>
              )}
            </div>
            <Button type="submit" variant="primary" size="md" className="h-9" disabled={busy}>
              {busy ? "Creating…" : "Create token"}
            </Button>
          </form>

          {fresh && (
            <div
              ref={freshRef}
              tabIndex={-1}
              role="group"
              aria-labelledby={`${id}-fresh-title`}
              className="space-y-2 rounded-2xl border border-ink/15 bg-surface p-4 focus:outline-none"
            >
              <p id={`${id}-fresh-title`} className="text-[13px] font-medium">
                “{fresh.name}” is ready. Copy it now: you won't be able to see it again.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-lg bg-white px-3 py-2 font-mono text-[12.5px]" aria-label="New access token">
                  {fresh.token}
                </code>
                <Button
                  variant="outline"
                  onClick={() => {
                    copy(fresh.token);
                    toast("Token copied");
                  }}
                >
                  Copy
                </Button>
                <Button variant="ghost" onClick={() => setFresh(null)}>
                  Done
                </Button>
              </div>
            </div>
          )}

          {loadError && <p className="text-[13px] text-red-700">{loadError}</p>}
          {tokens && tokens.length > 0 && (
            <table className="w-full text-left text-[13px]">
              <caption className="sr-only">Your access tokens</caption>
              <thead className="text-grey">
                <tr className="border-b border-black/[0.08]">
                  <th scope="col" className="py-2 pr-3 font-normal">
                    Name
                  </th>
                  <th scope="col" className="py-2 pr-3 font-normal">
                    Token
                  </th>
                  <th scope="col" className="hidden py-2 pr-3 font-normal sm:table-cell">
                    Created
                  </th>
                  <th scope="col" className="py-2 pr-3 font-normal">
                    Last used
                  </th>
                  <th scope="col" className="py-2 font-normal">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {tokens.map((t) => (
                  <tr key={t.id} className="border-b border-black/[0.06] last:border-0">
                    <td className="py-2.5 pr-3 font-medium">{t.name}</td>
                    <td className="py-2.5 pr-3 font-mono text-[12px] text-muted">{t.prefix}…</td>
                    <td className="hidden py-2.5 pr-3 sm:table-cell">{when(t.createdAt)}</td>
                    <td className="py-2.5 pr-3">{when(t.lastUsedAt)}</td>
                    <td className="py-2.5 text-right">
                      <Button
                        variant="danger"
                        size="sm"
                        aria-label={`Revoke ${t.name}`}
                        onClick={async () => {
                          if (!confirm(`Revoke “${t.name}”? Anything using it stops working straight away. This can't be undone.`)) return;
                          try {
                            await tokenApi(`/api/tokens/${t.id}`, { method: "DELETE" });
                            toast(`Revoked “${t.name}”`);
                            load();
                            nameRef.current?.focus();
                          } catch (err) {
                            toast((err as Error).message);
                          }
                        }}
                      >
                        Revoke
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {tokens && tokens.length === 0 && !fresh && <p className="text-grey text-[13px]">You don't have any tokens yet.</p>}
        </>
      )}
    </section>
  );
}
