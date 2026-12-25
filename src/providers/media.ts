import { getCredential } from "@/lib/credentials";
import { NotConfiguredError, PermanentError } from "@/lib/errors";
import { http, httpJson } from "@/lib/http";
import { getSettings } from "@/lib/settings";

export async function generateImage(prompt: string, portrait: boolean) {
  const key = await getCredential("OPENAI_API_KEY");
  if (!key) throw new NotConfiguredError("Add an OpenAI API key under Settings to generate images.");
  const { imageModel } = await getSettings();
  const r = await httpJson<{ data: { b64_json: string }[] }>("https://api.openai.com/v1/images/generations", {
    service: "OpenAI Images", method: "POST", timeoutMs: 240_000,
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model: imageModel, prompt: `${prompt}\n\nDo not depict any real, identifiable person, brand logo or trademark.`, n: 1, size: portrait ? "1024x1536" : "1536x1024", quality: "medium" }),
  });
  return Buffer.from(r.data[0].b64_json, "base64");
}

export type StockHit = {
  provider: "pexels" | "openverse"; kind: "image" | "video"; id: string; title: string; preview: string; download: string;
  license: string; attribution: string; sourceUrl: string;
};

async function pexels(q: string, kind: "image" | "video", portrait: boolean): Promise<StockHit[]> {
  const key = await getCredential("PEXELS_API_KEY");
  if (!key) throw new NotConfiguredError("Add a free Pexels API key under Settings to search Pexels.");
  const params = new URLSearchParams({ query: q, per_page: "12", orientation: portrait ? "portrait" : "landscape" });
  const o = { service: "Pexels", headers: { authorization: key } };
  const base = { provider: "pexels" as const, license: "Pexels License" };
  if (kind === "image") {
    const r = await httpJson<{ photos: { id: number; alt: string; url: string; photographer: string; src: { medium: string; large2x: string } }[] }>(`https://api.pexels.com/v1/search?${params}`, o);
    return r.photos.map((p) => ({ ...base, kind, id: String(p.id), title: p.alt || "Photo", preview: p.src.medium, download: p.src.large2x, attribution: `Photo by ${p.photographer} on Pexels`, sourceUrl: p.url }));
  }
  type F = { width: number; height: number; link: string; file_type: string };
  const r = await httpJson<{ videos: { id: number; url: string; image: string; user: { name: string }; video_files: F[] }[] }>(`https://api.pexels.com/videos/search?${params}`, o);
  return r.videos.flatMap((v) => {
    const f = v.video_files.filter((x) => x.file_type === "video/mp4" && Math.min(x.width, x.height) <= 1080).sort((a, b) => b.width * b.height - a.width * a.height)[0];
    return f ? [{ ...base, kind, id: String(v.id), title: "Stock clip", preview: v.image, download: f.link, attribution: `Video by ${v.user.name} on Pexels`, sourceUrl: v.url }] : [];
  });
}
async function openverse(q: string): Promise<StockHit[]> {
  // Only licences that allow commercial use and changes. Works without a key, at a low daily limit.
  const params = new URLSearchParams({ q, page_size: "12", license_type: "commercial,modification", mature: "false" });
  type R = { id: string; title: string; url: string; thumbnail: string; license: string; license_version: string; license_url: string; attribution: string; foreign_landing_url: string };
  const r = await httpJson<{ results: R[] }>(`https://api.openverse.org/v1/images/?${params}`, { service: "Openverse", retries: 0 });
  return r.results.map((x) => ({
    provider: "openverse", kind: "image", id: x.id, title: x.title || "Untitled", preview: x.thumbnail, download: x.url,
    license: x.license === "cc0" || x.license === "pdm" ? x.license.toUpperCase() : `CC ${x.license.toUpperCase()} ${x.license_version}`,
    attribution: x.attribution, sourceUrl: x.foreign_landing_url,
  }));
}
export const searchStock = (provider: StockHit["provider"], q: string, kind: "image" | "video", portrait: boolean) =>
  provider === "pexels" ? pexels(q, kind, portrait) : openverse(q);

const MAX_STOCK = 200 * 1024 * 1024;
/** Looks the item up again on the provider's side by re-running the search, so a client can't make us fetch an arbitrary URL. */
export async function fetchStock(provider: StockHit["provider"], q: string, kind: "image" | "video", portrait: boolean, id: string) {
  const hit = (await searchStock(provider, q, kind, portrait)).find((h) => h.id === id);
  if (!hit) throw new PermanentError("That stock item is no longer in the search results. Search again.");
  const url = new URL(hit.download);
  if (url.protocol !== "https:" || /^(localhost|\[|\d+\.\d+\.\d+\.\d+$)/.test(url.hostname) || !url.hostname.includes(".")) throw new PermanentError("The stock provider returned an unsafe address.");
  const res = await http(hit.download, { service: "Stock download", timeoutMs: 120_000, headers: { "user-agent": "youtube-automation/0.1" } });
  if (Number(res.headers.get("content-length") ?? 0) > MAX_STOCK) throw new PermanentError("That file is larger than 200 MB.");
  const chunks: Uint8Array[] = [];
  let n = 0;
  for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
    if ((n += c.length) > MAX_STOCK) throw new PermanentError("That file is larger than 200 MB.");
    chunks.push(c);
  }
  return { hit, data: Buffer.concat(chunks) };
}
