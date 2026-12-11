import "dotenv/config";
import path from "node:path";

const env = process.env;

/** Central configuration, read from environment variables (see .env.example). */
export const config = {
  /** Postgres connection string. When empty, an embedded PGlite database is used (local mode). */
  databaseUrl: env.DATABASE_URL || env.NETLIFY_DATABASE_URL || "",
  /** Folder for local data: embedded database + image files. */
  dataDir: path.resolve(env.DATA_DIR ?? "./data"),

  storage: {
    /** "local" (files on disk) or "r2" (Cloudflare R2 / any S3-compatible bucket). */
    driver: (env.STORAGE_DRIVER ?? (env.R2_BUCKET ? "r2" : "local")) as "local" | "r2",
    r2: {
      accountId: env.R2_ACCOUNT_ID ?? "",
      accessKeyId: env.R2_ACCESS_KEY_ID ?? "",
      secretAccessKey: env.R2_SECRET_ACCESS_KEY ?? "",
      bucket: env.R2_BUCKET ?? "",
      endpoint: env.R2_ENDPOINT ?? "",
      /** Public base URL of the bucket (r2.dev or custom domain). If empty, files are proxied by the API. */
      publicBaseUrl: (env.R2_PUBLIC_BASE_URL ?? "").replace(/\/$/, ""),
    },
  },

  server: {
    port: Number(env.PORT ?? 8787),
    /** Public URL of the API/web app, used to build absolute image URLs (MCP results). */
    publicUrl: (env.PUBLIC_URL ?? `http://localhost:${env.PORT ?? 8787}`).replace(/\/$/, ""),
    /** When set, every /api and /mcp request must send `Authorization: Bearer <token>` (or ?token=). */
    apiToken: env.API_TOKEN ?? "",
  },

  /**
   * "Sign in with Google" through Firebase Authentication. On when FIREBASE_PROJECT_ID is set:
   * the web app then signs people in with Google, and only ALLOWED_EMAILS get in.
   * API_TOKEN keeps working alongside it, for MCP clients and scripts.
   */
  auth: {
    firebase: {
      projectId: env.FIREBASE_PROJECT_ID ?? "",
      apiKey: env.FIREBASE_API_KEY ?? "",
      authDomain: env.FIREBASE_AUTH_DOMAIN || (env.FIREBASE_PROJECT_ID ? `${env.FIREBASE_PROJECT_ID}.firebaseapp.com` : ""),
      appId: env.FIREBASE_APP_ID ?? "",
    },
    /** Comma-separated emails (or "@example.com" for a whole domain). Empty = nobody. */
    allowedEmails: (env.ALLOWED_EMAILS ?? "")
      .split(/[\s,]+/)
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  },

  claude: {
    apiKey: env.ANTHROPIC_API_KEY ?? "",
    model: env.CLAUDE_MODEL ?? "claude-opus-5-5",
    effort: (env.CLAUDE_EFFORT ?? "low") as "low" | "medium" | "high" | "xhigh" | "max",
    /** Max section crops sent to Claude per page (each costs ~1-5k input tokens). */
    maxSectionsPerCall: Number(env.CLAUDE_MAX_SECTIONS ?? 12),
  },

  embeddings: {
    /** "clip" = local CLIP model (free, ~150 MB download on first use); "off" = disabled. */
    mode: (env.EMBEDDINGS ?? "clip") as "clip" | "off",
    model: env.CLIP_MODEL ?? "Xenova/clip-vit-base-patch32",
    cacheDir: path.resolve(env.MODEL_CACHE_DIR ?? "./data/models"),
  },

  worker: {
    /** Run the job worker inside the server process (local mode default). */
    embedded: (env.EMBEDDED_WORKER ?? (env.DATABASE_URL || env.NETLIFY_DATABASE_URL ? "false" : "true")) === "true",
    /** How often to check for jobs while busy, and for a while after the last job. */
    pollMs: Number(env.WORKER_POLL_MS ?? 2000),
    /** Keep checking at pollMs for this long after the last job (people often add things in bursts). */
    idleAfterMs: Number(env.WORKER_IDLE_AFTER_MS ?? 2 * 60_000),
    /**
     * Longest gap between checks once idle. Over 5 minutes lets Neon's free compute scale to zero
     * between checks, so an idle worker no longer keeps the database awake (and using its hours).
     */
    idleMaxMs: Number(env.WORKER_IDLE_MAX_MS ?? 6 * 60_000),
    concurrency: Number(env.WORKER_CONCURRENCY ?? 2),
    /** Optional path to a Chromium binary for Playwright. */
    chromiumPath: env.CHROMIUM_PATH || undefined,
  },
};

export type Config = typeof config;
