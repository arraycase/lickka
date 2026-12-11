import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { config } from "../src/config.js";
import { createApp } from "../src/server/app.js";
import { isAllowedEmail } from "../src/server/auth.js";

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
