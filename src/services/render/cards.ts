import sharp from "sharp";
import type { Graphic } from "@/lib/cinema";
import type { Brand, Scene } from "@/lib/types";
import { FONT } from "./fonts";

export const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);
/** Rough advance width of heavy Archivo, in em. Errs on the wide side so text can't leave its box. */
const advance = (ch: string) => (/[\u2E80-\uFFFF]/.test(ch) ? 1.05 : /[mwMW@%]/.test(ch) ? 0.97 : /[A-Z0-9&]/.test(ch) ? 0.74 : /[ijltfr.,:;'!|()[\] ]/.test(ch) ? 0.4 : 0.64);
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

/** One thing on a card that arrives by itself. "cue" is the text to listen for in the narration. */
export type Part = { svg: string; cue: string; from?: "left" | "below"; count?: { text: string; x: number; y: number; size: number; fill: string } };
export const canvas = (w: number, h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
/** "Rent: $1,200" gives a label and a number. Null when a line has no single clear number. */
export function parseBar(line: string) {
  const m = line.match(/^(.+?)[:=]\s*([^\d-]{0,3})(-?\d[\d,]*(?:\.\d+)?)\s*(.{0,12})$/);
  return m ? { label: m[1].trim(), value: Number(m[3].replace(/,/g, "")), shown: `${m[2]}${m[3]}${m[4] ? (/^[%a-z]/i.test(m[4]) && !m[4].startsWith("%") ? ` ${m[4]}` : m[4]) : ""}`.trim() } : null;
}

export function cardLayers(scene: Pick<Scene, "heading" | "onScreenText" | "visual">, w: number, h: number, b: Brand): { backdrop: string; parts: Part[] } {
  const portrait = h > w, m = Math.min(w, h), pad = m * 0.09, bw = portrait ? w - pad * 2 : w * 0.7;
  // The lower part stays empty for captions.
  const top = portrait ? h * 0.14 : h * 0.12, bottom = portrait ? h * 0.72 : h * 0.8;
  const items = scene.onScreenText.map((t) => t.trim()).filter(Boolean), rest = items.filter((x) => x.toLowerCase() !== scene.heading.toLowerCase());
  const head = (max: number, share: number, width = bw) => fit(scene.heading, { w: width, h: (bottom - top) * share, max: m * max, min: m * 0.035 }), parts: Part[] = [];
  const bars = scene.visual === "chart" ? items.map(parseBar) : [];
  const wide = w - pad * 2;
  if (scene.visual === "stat" && items[0]) {
    const big = fit(items[0], { w: bw, h: (bottom - top) * 0.5, max: m * 0.3, min: m * 0.07 }), sub = fit(items.slice(1).join(" ") || scene.heading, { w: bw, h: (bottom - top) * 0.35, max: m * 0.065, min: m * 0.035 });
    const y = top + (bottom - top - big.height - sub.height - m * 0.05) / 2;
    parts.push({ svg: textBlock(big, pad, y, b.primary, { weight: 800 }), cue: items[0], ...(big.lines.length === 1 && { count: { text: items[0], x: pad, y, size: big.size, fill: b.primary } }) }, { svg: textBlock(sub, pad, y + big.height + m * 0.05, b.text, { weight: 600 }), cue: "", from: "below" });
  } else if (scene.visual === "quote") {
    const q = fit(items[0] ?? scene.heading, { w: bw - m * 0.06, h: (bottom - top) * 0.85, max: m * 0.095, min: m * 0.035, line: 1.25 }), y = top + (bottom - top - q.height) / 2;
    parts.push({ svg: `<rect x="${pad}" y="${y}" width="${m * 0.014}" height="${q.height}" fill="${b.primary}"/>`, cue: "", from: "below" }, { svg: textBlock(q, pad + m * 0.06, y, b.text, { weight: 600, line: 1.25 }), cue: "", from: "left" });
  } else if (bars.length > 1 && bars.every((x) => x && x.value >= 0) && bars.some((x) => x!.value > 0)) {
    // Bars start at zero, so their lengths can be compared honestly.
    const list = bars.slice(0, 6) as NonNullable<ReturnType<typeof parseBar>>[], t = head(0.075, 0.25, wide), y0 = top + t.height + m * 0.07, row = Math.min((bottom - y0) / list.length, m * 0.16), peak = Math.max(...list.map((x) => x.value));
    const labelW = portrait ? wide : wide * 0.28, barX = portrait ? pad : pad + labelW + m * 0.03, room = wide - (barX - pad) - m * 0.24;
    parts.push({ svg: textBlock(t, pad, top, b.text), cue: "" }, ...list.map((x, i): Part => {
      const y = y0 + i * row, bh = row * (portrait ? 0.34 : 0.52), by = portrait ? y + row * 0.42 : y + (row - bh) / 2, len = Math.max(m * 0.006, (x.value / peak) * room), f = fit(x.label, { w: labelW, h: portrait ? row * 0.36 : row * 0.8, max: m * 0.045, min: m * 0.024 });
      return { cue: x.label, from: "left", svg: `${textBlock(f, pad, portrait ? y : y + (row - f.height) / 2, b.text, { weight: 600 })}<rect x="${barX}" y="${by}" width="${len}" height="${bh}" rx="${m * 0.006}" fill="${x.value === peak ? b.primary : b.secondary}"/>${textBlock({ size: Math.min(bh * 0.9, m * 0.05), lines: [x.shown] }, barX + len + m * 0.02, by + bh * 0.08, b.text, { weight: 800 })}` };
    }));
  } else if (scene.visual === "timeline" && rest.length >= 2) {
    const list = rest.slice(0, 5), t = head(0.075, 0.25, wide), y0 = top + t.height + m * 0.1, step = portrait ? (bottom - y0) / list.length : wide / list.length, line = m * 0.008;
    parts.push({ svg: textBlock(t, pad, top, b.text), cue: "" }, { svg: portrait ? `<rect x="${pad + m * 0.02 - line / 2}" y="${y0}" width="${line}" height="${bottom - y0 - step * 0.4}" fill="${b.secondary}"/>` : `<rect x="${pad}" y="${y0 + m * 0.02 - line / 2}" width="${wide}" height="${line}" fill="${b.secondary}"/>`, cue: "", from: "left" }, ...list.map((s, i): Part => {
      const [when, what] = /^(.{1,24}?)[:|]\s*(.+)$/.exec(s)?.slice(1) ?? ["", s], x = portrait ? pad + m * 0.1 : pad + i * step, y = portrait ? y0 + i * step : y0 + m * 0.08, width = portrait ? wide - m * 0.1 : step - m * 0.04;
      const a = when ? fit(when, { w: width, h: m * 0.09, max: m * 0.06, min: m * 0.03 }) : null, f = fit(what, { w: width, h: (portrait ? step : bottom - y) * 0.75 - (a?.height ?? 0), max: m * 0.042, min: m * 0.024 });
      return { cue: s, from: "below", svg: `<circle cx="${pad + m * 0.02 + (portrait ? 0 : i * step)}" cy="${y0 + m * 0.02 + (portrait ? i * step : 0)}" r="${m * 0.02}" fill="${b.primary}"/>${a ? textBlock(a, x, y, b.primary, { weight: 800 }) : ""}${textBlock(f, x, y + (a?.height ?? 0) + m * 0.01, b.text, { weight: 600 })}` };
    }));
  } else if (scene.visual === "process" && rest.length >= 2) {
    const list = rest.slice(0, 5), t = head(0.075, 0.25, wide), y0 = top + t.height + m * 0.08, gap = m * 0.06, bwid = portrait ? wide : (wide - gap * (list.length - 1)) / list.length, bh = portrait ? (bottom - y0 - gap * (list.length - 1)) / list.length : Math.min(bottom - y0, m * 0.42);
    parts.push({ svg: textBlock(t, pad, top, b.text), cue: "" }, ...list.map((s, i): Part => {
      const x = pad + (portrait ? 0 : i * (bwid + gap)), y = y0 + (portrait ? i * (bh + gap) : 0), f = fit(s, { w: bwid - m * 0.06, h: bh - m * 0.05, max: m * 0.05, min: m * 0.024 }), c = m * 0.016;
      const arrow = !i ? "" : portrait ? `<path d="M${x + bwid / 2 - c} ${y - gap / 2 - c / 2}h${c * 2}l${-c} ${c * 1.4}z" fill="${b.primary}"/>` : `<path d="M${x - gap / 2 - c / 2} ${y + bh / 2 - c}v${c * 2}l${c * 1.4} ${-c}z" fill="${b.primary}"/>`;
      return { cue: s, from: portrait ? "below" : "left", svg: `${arrow}<rect x="${x}" y="${y}" width="${bwid}" height="${bh}" rx="${m * 0.018}" fill="${b.text}" fill-opacity=".09" stroke="${b.secondary}" stroke-width="${m * 0.004}"/>${textBlock(f, x + m * 0.03, y + (bh - f.height) / 2, b.text, { weight: 600 })}` };
    }));
  } else if (scene.visual === "comparison" && items.length >= 2) {
    const t = head(0.075, 0.3), y0 = top + t.height + m * 0.06, gap = m * 0.04, H = bottom - y0, cw = portrait ? wide : (wide - gap) / 2, ch = portrait ? (H - gap) / 2 : H;
    parts.push({ svg: textBlock(t, pad, top, b.text), cue: "" }, ...items.slice(0, 2).map((s, i): Part => {
      const x = pad + (portrait ? 0 : i * (cw + gap)), y = y0 + (portrait ? i * (ch + gap) : 0), f = fit(s, { w: cw - m * 0.1, h: ch - m * 0.1, max: m * 0.07, min: m * 0.03 });
      return { cue: s, from: "below", svg: `<rect x="${x}" y="${y}" width="${cw}" height="${ch}" rx="${m * 0.02}" fill="${b.text}" opacity=".08"/><rect x="${x}" y="${y}" width="${cw}" height="${m * 0.012}" fill="${i ? b.secondary : b.primary}"/>${textBlock(f, x + m * 0.05, y + (ch - f.height) / 2, b.text, { weight: 600 })}` };
    }));
  } else if (["bullets", "steps", "chart", "timeline", "process"].includes(scene.visual) || (scene.visual === "comparison" && items.length)) {
    const list = rest.slice(0, 5), t = head(list.length ? 0.085 : 0.13, list.length ? 0.38 : 0.8);
    const y0 = top + t.height + m * 0.07, row = list.length ? Math.min((bottom - y0) / list.length, m * 0.17) : 0, ind = m * (scene.visual === "steps" ? 0.11 : 0.06);
    parts.push({ svg: textBlock(t, pad, top, b.text), cue: "" }, ...list.map((s, i): Part => {
      const f = fit(s, { w: bw - ind, h: row * 0.9, max: m * 0.055, min: m * 0.026 }), y = y0 + i * row;
      const mark = scene.visual === "steps"
        ? `<circle cx="${pad + m * 0.035}" cy="${y + f.size * 0.55}" r="${m * 0.035}" fill="${b.primary}"/><text x="${pad + m * 0.035}" y="${y + f.size * 0.55 + m * 0.014}" font-family="${FONT}" font-size="${m * 0.04}" font-weight="800" fill="${b.background}" text-anchor="middle">${i + 1}</text>`
        : `<rect x="${pad}" y="${y + f.size * 0.38}" width="${m * 0.025}" height="${m * 0.025}" fill="${b.primary}"/>`;
      return { svg: mark + textBlock(f, pad + ind, y, b.text, { weight: 600 }), cue: s, from: "left" };
    }));
  } else {
    const t = head(0.14, 0.7), sub = rest[0], f = sub ? fit(sub, { w: bw, h: (bottom - top) * 0.25, max: m * 0.055, min: m * 0.03 }) : null;
    const y = top + (bottom - top - t.height - (f ? f.height + m * 0.05 : 0)) / 2;
    parts.push({ svg: `<rect x="${pad}" y="${y - m * 0.05}" width="${m * 0.12}" height="${m * 0.014}" fill="${b.primary}"/>${textBlock(t, pad, y, b.text, { weight: 800 })}`, cue: "", from: "below" });
    if (f) parts.push({ svg: textBlock(f, pad, y + t.height + m * 0.05, b.secondary, { weight: 600 }), cue: sub, from: "below" });
  }
  // Diagrams use the full width, so a decoration would sit behind their labels.
  const plain = ["chart", "timeline", "process"].includes(scene.visual);
  return { backdrop: plain ? `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${b.background}"/><stop offset="1" stop-color="${b.secondary}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="${b.background}"/><rect width="${w}" height="${h}" fill="url(#bg)" opacity=".16"/>` : backdrop(w, h, b, scene.heading + scene.visual), parts };
}
export function cardSvg(scene: Parameters<typeof cardLayers>[0], w: number, h: number, b: Brand) {
  const c = cardLayers(scene, w, h, b);
  return canvas(w, h, c.backdrop + c.parts.map((p) => p.svg).join(""));
}
export const renderCard = (scene: Parameters<typeof cardSvg>[0], w: number, h: number, b: Brand, file: string) =>
  sharp(Buffer.from(cardSvg(scene, w, h, b))).png().toFile(file);

/** Graphics that lie over footage. They stay clear of the caption area and of the buttons a phone draws over a Short. */
export function graphicSvg(g: Graphic, w: number, h: number, b: Brand) {
  const portrait = h > w, m = Math.min(w, h), pad = m * 0.08, max = portrait ? w * 0.74 : w * 0.5, box = m * 0.028;
  const panel = (x: number, y: number, wide: number, high: number) => `<rect x="${x}" y="${y}" width="${wide}" height="${high}" fill="${b.background}" fill-opacity=".9"/>`;
  if (g.kind === "lower_third") {
    const t = fit(g.text, { w: max, h: m * 0.1, max: m * 0.052, min: m * 0.03 }), s = g.sub ? fit(g.sub, { w: max, h: m * 0.07, max: m * 0.034, min: m * 0.024 }) : null;
    const wide = Math.max(...t.lines.map((l) => textWidth(l, t.size)), ...(s?.lines.map((l) => textWidth(l, s.size)) ?? [0])) + box * 2, high = t.height + (s ? s.height + m * 0.008 : 0) + box * 1.6, y = h * (portrait ? 0.64 : 0.76) - high;
    return canvas(w, h, `${panel(pad, y, wide, high)}<rect x="${pad}" y="${y}" width="${m * 0.009}" height="${high}" fill="${b.primary}"/>${textBlock(t, pad + box, y + box * 0.8, b.text, { weight: 800 })}${s ? textBlock(s, pad + box, y + box * 0.8 + t.height + m * 0.008, b.secondary, { weight: 600 }) : ""}`);
  }
  if (g.kind === "subscribe") {
    const f = fit(g.text || "Subscribe", { w: w * 0.4, h: m * 0.06, max: m * 0.038, min: m * 0.026 }), wide = textWidth(f.lines[0], f.size) + box * 2, high = f.size * 2;
    return canvas(w, h, `<rect x="${portrait ? pad : w - pad - wide}" y="${h * (portrait ? 0.12 : 0.09)}" width="${wide}" height="${high}" rx="${high / 2}" fill="${b.primary}"/>${textBlock({ size: f.size, lines: f.lines.slice(0, 1) }, (portrait ? pad : w - pad - wide) + box, h * (portrait ? 0.12 : 0.09) + f.size * 0.5, b.background, { weight: 800 })}`);
  }
  const big = g.kind === "keyword", f = fit(g.text, { w: max, h: h * 0.24, max: m * (big ? 0.12 : 0.06), min: m * 0.034 }), wide = Math.max(...f.lines.map((l) => textWidth(l, f.size))) + box * 2, high = f.height + box * 1.8, y = h * (portrait ? 0.24 : 0.2);
  return canvas(w, h, big ? `<rect x="${pad}" y="${y}" width="${wide}" height="${high}" fill="${b.primary}"/>${textBlock(f, pad + box, y + box * 0.9, b.background, { weight: 800 })}` : `${panel(pad, y, wide, high)}<rect x="${pad}" y="${y + high - m * 0.007}" width="${wide}" height="${m * 0.007}" fill="${b.primary}"/>${textBlock(f, pad + box, y + box * 0.8, b.text, { weight: 600 })}`);
}
/** The number counting up to its real value, for the first second a figure is on screen. */
export function countUp(text: string, steps = 16) {
  const m = text.match(/^(\D*)(\d[\d,]*)(\.\d+)?(.*)$/);
  if (!m || /\d/.test(m[4])) return null;
  const end = Number(m[2].replace(/,/g, "") + (m[3] ?? "")), digits = (m[3] ?? ".").length - 1;
  // A year isn't an amount, and very small numbers have nothing to count.
  if (end < 5 || (/^(19|20)\d\d$/.test(m[2]) && !m[1] && !m[4])) return null;
  return Array.from({ length: steps }, (_, i) => { const p = (i + 1) / steps, v = i === steps - 1 ? end : end * (1 - (1 - p) ** 3); return `${m[1]}${v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: m[2].includes(",") })}${m[4]}`; });
}
