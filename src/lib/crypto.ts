import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { env } from "./env";

const key = () => Buffer.from(env().ENCRYPTION_KEY, "base64");

/** AES-256-GCM. `context` is authenticated, so a value can't be moved to another row and still decrypt. */
export function encrypt(plain: string, context: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  c.setAAD(Buffer.from(context));
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${Buffer.concat([iv, c.getAuthTag(), body]).toString("base64")}`;
}

export function decrypt(value: string, context: string) {
  const [version, data] = value.split(".");
  if (version !== "v1" || !data) throw new Error("Stored secret has an unknown format");
  const buf = Buffer.from(data, "base64");
  const d = createDecipheriv("aes-256-gcm", key(), buf.subarray(0, 12));
  d.setAAD(Buffer.from(context));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString("utf8");
}

const N = 2 ** 15;
const scrypt = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scryptCb(password, salt, 64, { N, r: 8, p: 1, maxmem: 128 * N * 8 * 2 }, (e, k) => (e ? reject(e) : resolve(k))));

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString("base64")}:${(await scrypt(password, salt)).toString("base64")}`;
}
export async function verifyPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(":").map((s) => Buffer.from(s, "base64"));
  return timingSafeEqual(await scrypt(password, salt), hash);
}
export const sha256 = (v: string | Buffer) => createHash("sha256").update(v).digest("hex");
export const token = () => randomBytes(32).toString("base64url");
