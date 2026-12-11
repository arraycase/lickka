import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { config } from "../src/config.js";
import { createApp } from "../src/server/app.js";
import { isAllowedEmail } from "../src/server/auth.js";
import { memoryTokenStore } from "../src/server/tokens.js";

const PROJECT = "test-project";
let sign: (claims: Record<string, unknown>, opts?: { project?: string; exp?: string }) => Promise<string>;
let authKeys: ReturnType<typeof createLocalJWKSet>;
let otherKeyToken: string;

beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  authKeys = createLocalJWKSet({ keys: [jwk] });
  sign = (claims, opts = {}) =>
    new SignJWT({ email_verified: true, ...claims })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(`https://securetoken.google.com/${opts.project ?? PROJECT}`)
      .setAudience(opts.project ?? PROJECT)
      .setSubject("uid-1")
      .setIssuedAt()
      .setExpirationTime(opts.exp ?? "1h")
      .sign(privateKey);
  const other = await generateKeyPair("RS256");
  otherKeyToken = await new SignJWT({ email: "me@example.com", email_verified: true })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(`https://securetoken.google.com/${PROJECT}`)
    .setAudience(PROJECT)
    .setSubject("uid-1")
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(other.privateKey);
});

const saved = structuredClone({ server: config.server, auth: config.auth });
afterEach(() => {
  config.server.apiToken = saved.server.apiToken;
  config.auth.firebase.projectId = saved.auth.firebase.projectId;
  config.auth.allowedEmails = saved.auth.allowedEmails;
});

function setup({ apiToken = "", google = true, allowed = ["me@example.com", "@team.dev"] } = {}) {
  config.server.apiToken = apiToken;
  config.auth.firebase.projectId = google ? PROJECT : "";
  config.auth.allowedEmails = allowed;
  const app = createApp({ authKeys });
  return (token?: string, path = "/api/taxonomy") =>
    Promise.resolve(app.request(path, { headers: token ? { authorization: `Bearer ${token}` } : {} })).then((r: Response) => r.status);
}

describe("Google sign-in", () => {
  it("lets in allowed emails and whole allowed domains", async () => {
    const get = setup();
    expect(await get(await sign({ email: "me@example.com" }))).toBe(200);
    expect(await get(await sign({ email: "Anyone@Team.dev" }))).toBe(200);
  });

  it("refuses other accounts with 403, and missing or bad tokens with 401", async () => {
    const get = setup();
    expect(await get(await sign({ email: "stranger@gmail.com" }))).toBe(403);
    expect(await get()).toBe(401);
    expect(await get("not-a-token")).toBe(401);
    expect(await get(otherKeyToken)).toBe(401); // signed by someone else's key
  });

  it("refuses expired tokens, other Firebase projects and unverified emails", async () => {
    const get = setup();
    expect(await get(await sign({ email: "me@example.com" }, { exp: "-1m" }))).toBe(401);
    expect(await get(await sign({ email: "me@example.com" }, { project: "someone-else" }))).toBe(401);
    expect(await get(await sign({ email: "me@example.com", email_verified: false }))).toBe(401);
  });

  it("lets nobody in when the allow-list is empty", async () => {
    const get = setup({ allowed: [] });
    expect(await get(await sign({ email: "me@example.com" }))).toBe(403);
  });

  it("still accepts the API token (for MCP clients)", async () => {
    const get = setup({ apiToken: "secret-token" });
    expect(await get("secret-token")).toBe(200);
    expect(await get("wrong-token")).toBe(401);
  });

  it("keeps /api/auth and /api/health public and reports the mode", async () => {
    const get = setup();
    expect(await get(undefined, "/api/auth")).toBe(200);
    expect(await get(undefined, "/api/health")).toBe(200);
    const app = createApp({ authKeys });
    const info = await (await app.request("/api/auth")).json();
    expect(info.mode).toBe("google");
    expect(info.firebase.projectId).toBe(PROJECT);
  });

  it("is open with no token and no Google sign-in configured (local mode)", async () => {
    const get = setup({ google: false });
    expect(await get()).toBe(200);
  });
});

describe("isAllowedEmail", () => {
  it("matches exact emails and @domain entries, case-insensitively", () => {
    expect(isAllowedEmail("A@B.com", ["a@b.com"])).toBe(true);
    expect(isAllowedEmail("x@b.com", ["@b.com"])).toBe(true);
    expect(isAllowedEmail("x@evilb.com", ["@b.com"])).toBe(false);
    expect(isAllowedEmail("x@b.com.evil.io", ["@b.com"])).toBe(false);
  });
});

describe("personal access tokens", () => {
  function tokenApp(allowed = ["me@example.com", "other@example.com"]) {
    config.server.apiToken = "shared-secret";
    config.auth.firebase.projectId = PROJECT;
    config.auth.allowedEmails = allowed;
    const tokens = memoryTokenStore();
    const app = createApp({ authKeys, tokens });
    const call = (path: string, token?: string, init: RequestInit = {}) =>
      Promise.resolve(
        app.request(path, { ...init, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) } }),
      ) as Promise<Response>;
    return { app, tokens, call };
  }
  const make = (call: ReturnType<typeof tokenApp>["call"], idToken: string, name = "Chrome") =>
    call("/api/tokens", idToken, { method: "POST", body: JSON.stringify({ name }) });

  it("a signed-in user makes a token, sees it once, and it works until revoked", async () => {
    const { call, tokens } = tokenApp();
    const me = await sign({ email: "me@example.com" });
    const res = await make(call, me);
    expect(res.status).toBe(201);
    const made = await res.json();
    expect(made.token).toMatch(/^dlk_[A-Za-z0-9_-]{40,}$/);
    expect(made.prefix).toBe(made.token.slice(0, 10));
    // Only the hash is stored.
    expect(tokens.rows[0].tokenHash).not.toContain(made.token);
    expect(JSON.stringify(tokens.rows)).not.toContain(made.token);

    expect((await call("/api/taxonomy", made.token)).status).toBe(200);
    const list = await (await call("/api/tokens", me)).json();
    expect(list.tokens).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain(made.token);
    expect(list.tokens[0].lastUsedAt).not.toBeNull();

    expect((await call(`/api/tokens/${made.id}`, me, { method: "DELETE" })).status).toBe(200);
    expect((await call("/api/taxonomy", made.token)).status).toBe(401);
  });

  it("only Google sign-in manages tokens: not a personal token, not the shared token, not other people", async () => {
    const { call } = tokenApp();
    const me = await sign({ email: "me@example.com" });
    const made = await (await make(call, me)).json();
    expect((await make(call, made.token)).status).toBe(403);
    expect((await call("/api/tokens", made.token)).status).toBe(403);
    expect((await call("/api/tokens", "shared-secret")).status).toBe(403);
    const other = await sign({ email: "other@example.com" });
    expect((await call(`/api/tokens/${made.id}`, other, { method: "DELETE" })).status).toBe(404);
    expect((await (await call("/api/tokens", other)).json()).tokens).toHaveLength(0);
    expect((await call("/api/taxonomy", made.token)).status).toBe(200);
  });

  it("stops working when its owner is removed from the allow-list", async () => {
    const { call } = tokenApp();
    const made = await (await make(call, await sign({ email: "me@example.com" }))).json();
    config.auth.allowedEmails = ["other@example.com"];
    expect((await call("/api/taxonomy", made.token)).status).toBe(403);
  });

  it("rejects made-up tokens and caps how many one person can have", async () => {
    const { call } = tokenApp();
    expect((await call("/api/taxonomy", "dlk_" + "x".repeat(43))).status).toBe(401);
    const me = await sign({ email: "me@example.com" });
    for (let i = 0; i < 20; i++) expect((await make(call, me, `t${i}`)).status).toBe(201);
    expect((await make(call, me, "one too many")).status).toBe(400);
  });
});
