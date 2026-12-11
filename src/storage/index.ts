import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../config.js";

export interface Storage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<{ body: Buffer; contentType: string } | null>;
  delete(key: string): Promise<void>;
  /** Browser-reachable URL for a key. */
  url(key: string): string;
}

const CONTENT_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".m4v": "video/mp4",
  ".json": "application/json",
  ".html": "text/html",
};

export function contentTypeFor(key: string): string {
  return CONTENT_TYPES[path.extname(key).toLowerCase()] ?? "application/octet-stream";
}

function filesUrl(key: string): string {
  return `${config.server.publicUrl}/files/${key}`;
}

class LocalStorage implements Storage {
  constructor(private root: string) {}
  private resolve(key: string) {
    const p = path.resolve(this.root, key);
    if (!p.startsWith(this.root)) throw new Error("Invalid storage key");
    return p;
  }
  async put(key: string, body: Buffer) {
    const p = this.resolve(key);
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, body);
  }
  async get(key: string) {
    try {
      return { body: await fs.readFile(this.resolve(key)), contentType: contentTypeFor(key) };
    } catch {
      return null;
    }
  }
  async delete(key: string) {
    await fs.rm(this.resolve(key), { force: true });
  }
  url(key: string) {
    return filesUrl(key);
  }
}

class R2Storage implements Storage {
  private clientPromise: Promise<import("@aws-sdk/client-s3").S3Client>;
  constructor(private cfg: typeof config.storage.r2) {
    this.clientPromise = import("@aws-sdk/client-s3").then(
      ({ S3Client }) =>
        new S3Client({
          region: "auto",
          endpoint: cfg.endpoint || `https://${cfg.accountId}.r2.cloudflarestorage.com`,
          credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
          // Any S3-compatible store works (R2, Google Cloud / Firebase Storage via
          // R2_ENDPOINT=https://storage.googleapis.com). Google rejects the CRC checksum
          // headers newer AWS SDKs add by default, so only send checksums when required.
          requestChecksumCalculation: "WHEN_REQUIRED",
          responseChecksumValidation: "WHEN_REQUIRED",
        }),
    );
  }
  async put(key: string, body: Buffer, contentType: string) {
    const { PutObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await this.clientPromise;
    await client.send(
      new PutObjectCommand({
        Bucket: this.cfg.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: "public, max-age=31536000, immutable",
      }),
    );
  }
  async get(key: string) {
    const { GetObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await this.clientPromise;
    try {
      const res = await client.send(new GetObjectCommand({ Bucket: this.cfg.bucket, Key: key }));
      const bytes = await res.Body!.transformToByteArray();
      return { body: Buffer.from(bytes), contentType: res.ContentType ?? contentTypeFor(key) };
    } catch {
      return null;
    }
  }
  async delete(key: string) {
    const { DeleteObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await this.clientPromise;
    await client.send(new DeleteObjectCommand({ Bucket: this.cfg.bucket, Key: key }));
  }
  url(key: string) {
    return this.cfg.publicBaseUrl ? `${this.cfg.publicBaseUrl}/${key}` : filesUrl(key);
  }
}

let instance: Storage | null = null;

export function getStorage(): Storage {
  if (!instance) {
    instance =
      config.storage.driver === "r2"
        ? new R2Storage(config.storage.r2)
        : new LocalStorage(path.join(config.dataDir, "files"));
  }
  return instance;
}
