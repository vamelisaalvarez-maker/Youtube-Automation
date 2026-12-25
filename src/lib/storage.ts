import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { env } from "./env";

type Range = { start: number; end: number };
interface Storage {
  put(key: string, body: Readable | Buffer, mime: string): Promise<void>;
  read(key: string, range?: Range): Promise<Readable>;
  size(key: string): Promise<number>;
  remove(key: string): Promise<void>;
}

function local(root: string): Storage {
  const base = path.resolve(root);
  const at = (key: string) => {
    const p = path.resolve(/* turbopackIgnore: true */ base, key);
    if (!p.startsWith(base + path.sep)) throw new Error("Invalid storage key");
    return p;
  };
  return {
    async put(key, body) {
      await mkdir(path.dirname(at(key)), { recursive: true });
      await pipeline(Buffer.isBuffer(body) ? Readable.from([body]) : body, createWriteStream(at(key)));
    },
    async read(key, range) {
      await stat(at(key));
      return createReadStream(at(key), range);
    },
    size: async (key) => (await stat(at(key))).size,
    remove: (key) => rm(at(key), { force: true }),
  };
}

function s3(): Storage {
  const e = env();
  const Bucket = e.S3_BUCKET!;
  const client = new S3Client({
    region: e.S3_REGION, endpoint: e.S3_ENDPOINT, forcePathStyle: !!e.S3_ENDPOINT,
    credentials: e.S3_ACCESS_KEY_ID ? { accessKeyId: e.S3_ACCESS_KEY_ID, secretAccessKey: e.S3_SECRET_ACCESS_KEY ?? "" } : undefined,
  });
  return {
    async put(Key, Body, ContentType) { await new Upload({ client, params: { Bucket, Key, Body, ContentType } }).done(); },
    async read(Key, r) {
      const out = await client.send(new GetObjectCommand({ Bucket, Key, Range: r && `bytes=${r.start}-${r.end}` }));
      return out.Body as Readable;
    },
    async size(Key) { return (await client.send(new HeadObjectCommand({ Bucket, Key }))).ContentLength ?? 0; },
    async remove(Key) { await client.send(new DeleteObjectCommand({ Bucket, Key })); },
  };
}

let instance: Storage | undefined;
export const storage = () => (instance ??= env().S3_BUCKET ? s3() : local(env().STORAGE_DIR));

export async function readBuffer(key: string) {
  const chunks: Buffer[] = [];
  for await (const c of await storage().read(key)) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks);
}
export async function downloadTo(key: string, file: string) {
  await pipeline(await storage().read(key), createWriteStream(file));
}
