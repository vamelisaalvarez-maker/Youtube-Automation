import sharp from "sharp";
import type { Brand, Scene } from "@/lib/types";

export const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);
const FONT = "DejaVu Sans, Noto Sans, Arial, sans-serif";
/** Rough advance width of bold DejaVu Sans, in em. Errs on the wide side so text can't leave its box. */
const advance = (ch: string) => (/[\u2E80-\uFFFF]/.test(ch) ? 1.05 : /[mwMW@%]/.test(ch) ? 1.02 : /[A-Z0-9&]/.test(ch) ? 0.76 : /[ijltfr.,:;'!|()[\] ]/.test(ch) ? 0.42 : 0.68);
export const textWidth = (s: string, size: number) => [...s].reduce((n, c) => n + advance(c), 0) * size;

export function wrap(text: string, size: number, width: number) {
  const lines: string[] = [];
  let cur = "";
  for (let word of text.trim().split(/\s+/)) {
    while (textWidth(word, size) > width && word.length > 1) {
      let n = word.length - 1;
      while (n > 1 && textWidth(word.slice(0, n), size) > width) n--;
      if (cur) { lines.push(cur); cur = ""; }
      lines.push(word.slice(0, n));
      word = word.slice(n);
    }
    const next = cur ? `${cur} ${word}` : word;
    if (cur && textWidth(next, size) > width) { lines.push(cur); cur = word; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}
/** Largest size at which the text fits the box. */
export function fit(text: string, box: { w: number; h: number; max: number; min: number; line?: number }) {
  const lh = box.line ?? 1.15;
  for (let size = box.max; ; size = Math.floor(size * 0.93)) {
    const lines = wrap(text, size, box.w);
    if ((lines.length * size * lh <= box.h && !(size > box.min && lines.some((l) => textWidth(l, size) > box.w))) || size <= box.min) {
      return { size, lines: lines.slice(0, Math.max(1, Math.floor(box.h / (size * lh)))), height: Math.min(lines.length * size * lh, box.h) };
    }
  }
}
export const textBlock = (f: { size: number; lines: string[] }, x: number, y: number, fill: string, o: { anchor?: "start" | "middle"; weight?: number; line?: number; extra?: string } = {}) =>
  f.lines.map((l, i) => `<text x="${x}" y="${y + f.size * 0.82 + i * f.size * (o.line ?? 1.15)}" font-family="${FONT}" font-size="${f.size}" font-weight="${o.weight ?? 700}" fill="${fill}" text-anchor="${o.anchor ?? "start"}" ${o.extra ?? ""}>${esc(l)}</text>`).join("");

const seedOf = (s: string) => [...s].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 7);
/** Background shapes depend on the scene's own text, so neighbouring cards don't look stamped out. */
function backdrop(w: number, h: number, b: Brand, key: string) {
  const s = seedOf(key), r = (n: number) => ((s >>> (n * 5)) & 31) / 31, m = Math.min(w, h);
  const motif = [
    `<circle cx="${w * (0.72 + r(0) * 0.25)}" cy="${h * (0.1 + r(1) * 0.3)}" r="${m * (0.28 + r(2) * 0.2)}" fill="${b.secondary}" opacity=".16"/><circle cx="${w * (0.8 + r(3) * 0.2)}" cy="${h * (0.75 + r(4) * 0.2)}" r="${m * (0.12 + r(0) * 0.1)}" fill="${b.primary}" opacity=".2"/>`,
    `<path d="M${w} 0L${w * (0.55 + r(0) * 0.15)} 0L${w * (0.8 + r(1) * 0.1)} ${h}L${w} ${h}Z" fill="${b.secondary}" opacity=".14"/><path d="M${w} 0L${w * (0.82 + r(2) * 0.08)} 0L${w * 0.95} ${h}L${w} ${h}Z" fill="${b.primary}" opacity=".18"/>`,
    Array.from({ length: 24 }, (_, i) => `<circle cx="${w * 0.99 - (i % 4) * m * 0.075}" cy="${m * (0.08 + r(0) * 0.3) + Math.floor(i / 4) * m * 0.075}" r="${m * 0.014}" fill="${i % 3 ? b.secondary : b.primary}" opacity=".35"/>`).join(""),
  ][s % 3];
  return `<rect width="${w}" height="${h}" fill="${b.background}"/>${motif}`;
}

export function cardSvg(scene: Pick<Scene, "heading" | "onScreenText" | "visual">, w: number, h: number, b: Brand) {
  const portrait = h > w, m = Math.min(w, h), pad = m * 0.09, bw = portrait ? w - pad * 2 : w * 0.7;
  // The lower part stays empty for captions.
  const top = portrait ? h * 0.14 : h * 0.12, bottom = portrait ? h * 0.72 : h * 0.8;
  const items = scene.onScreenText.map((t) => t.trim()).filter(Boolean);
  let body = "";
  const head = (max: number, share: number) => fit(scene.heading, { w: bw, h: (bottom - top) * share, max: m * max, min: m * 0.035 });
  if (scene.visual === "stat" && items[0]) {
    const big = fit(items[0], { w: bw, h: (bottom - top) * 0.5, max: m * 0.3, min: m * 0.07 }), sub = fit(items.slice(1).join(" ") || scene.heading, { w: bw, h: (bottom - top) * 0.35, max: m * 0.065, min: m * 0.035 });
    const y = top + (bottom - top - big.height - sub.height - m * 0.05) / 2;
    body = textBlock(big, pad, y, b.primary, { weight: 800 }) + textBlock(sub, pad, y + big.height + m * 0.05, b.text, { weight: 600 });
  } else if (scene.visual === "quote") {
    const q = fit(items[0] ?? scene.heading, { w: bw - m * 0.06, h: (bottom - top) * 0.85, max: m * 0.095, min: m * 0.035, line: 1.25 }), y = top + (bottom - top - q.height) / 2;
    body = `<rect x="${pad}" y="${y}" width="${m * 0.014}" height="${q.height}" fill="${b.primary}"/>` + textBlock(q, pad + m * 0.06, y, b.text, { weight: 600, line: 1.25 });
  } else if (scene.visual === "comparison" && items.length >= 2) {
    const t = head(0.075, 0.3), y0 = top + t.height + m * 0.06, gap = m * 0.04, H = bottom - y0, cw = portrait ? w - pad * 2 : (w - pad * 2 - gap) / 2, ch = portrait ? (H - gap) / 2 : H;
    body = textBlock(t, pad, top, b.text) + items.slice(0, 2).map((s, i) => {
      const x = pad + (portrait ? 0 : i * (cw + gap)), y = y0 + (portrait ? i * (ch + gap) : 0), f = fit(s, { w: cw - m * 0.1, h: ch - m * 0.1, max: m * 0.07, min: m * 0.03 });
      return `<rect x="${x}" y="${y}" width="${cw}" height="${ch}" rx="${m * 0.02}" fill="${b.text}" opacity=".08"/><rect x="${x}" y="${y}" width="${cw}" height="${m * 0.012}" fill="${i ? b.secondary : b.primary}"/>${textBlock(f, x + m * 0.05, y + (ch - f.height) / 2, b.text, { weight: 600 })}`;
    }).join("");
  } else if (scene.visual === "bullets" || scene.visual === "steps" || (scene.visual === "comparison" && items.length)) {
    const list = items.filter((x) => x.toLowerCase() !== scene.heading.toLowerCase()).slice(0, 5), t = head(list.length ? 0.085 : 0.13, list.length ? 0.38 : 0.8);
    const y0 = top + t.height + m * 0.07, row = list.length ? Math.min((bottom - y0) / list.length, m * 0.17) : 0, ind = m * (scene.visual === "steps" ? 0.11 : 0.06);
    body = textBlock(t, pad, top, b.text) + list.map((s, i) => {
      const f = fit(s, { w: bw - ind, h: row * 0.9, max: m * 0.055, min: m * 0.026 }), y = y0 + i * row;
      const mark = scene.visual === "steps"
        ? `<circle cx="${pad + m * 0.035}" cy="${y + f.size * 0.55}" r="${m * 0.035}" fill="${b.primary}"/><text x="${pad + m * 0.035}" y="${y + f.size * 0.55 + m * 0.014}" font-family="${FONT}" font-size="${m * 0.04}" font-weight="800" fill="${b.background}" text-anchor="middle">${i + 1}</text>`
        : `<rect x="${pad}" y="${y + f.size * 0.38}" width="${m * 0.025}" height="${m * 0.025}" fill="${b.primary}"/>`;
      return mark + textBlock(f, pad + ind, y, b.text, { weight: 600 });
    }).join("");
  } else {
    const t = head(0.14, 0.7), sub = items.filter((x) => x.toLowerCase() !== scene.heading.toLowerCase())[0], f = sub ? fit(sub, { w: bw, h: (bottom - top) * 0.25, max: m * 0.055, min: m * 0.03 }) : null;
    const y = top + (bottom - top - t.height - (f ? f.height + m * 0.05 : 0)) / 2;
    body = `<rect x="${pad}" y="${y - m * 0.05}" width="${m * 0.12}" height="${m * 0.014}" fill="${b.primary}"/>` + textBlock(t, pad, y, b.text, { weight: 800 }) + (f ? textBlock(f, pad, y + t.height + m * 0.05, b.secondary, { weight: 600 }) : "");
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${backdrop(w, h, b, scene.heading + scene.visual)}${body}</svg>`;
}
export const renderCard = (scene: Parameters<typeof cardSvg>[0], w: number, h: number, b: Brand, file: string) =>
  sharp(Buffer.from(cardSvg(scene, w, h, b))).png().toFile(file);
