import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";

/** Short, readable, prefixed ids such as `itm_8k2m4x9q1c7t`. */
export function newId(prefix: "src" | "cap" | "itm" | "col" | "job" | "flw" | "prj" | "vid" | "tok"): string {
  const bytes = randomBytes(12);
  let out = "";
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return `${prefix}_${out}`;
}
