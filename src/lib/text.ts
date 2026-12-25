import { words } from "./format";

/** Jaccard overlap of meaningful words, 0..1. */
export function similarity(a: string, b: string) {
  const x = new Set(words(a)), y = new Set(words(b));
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
}
/** Overlap of three-word sequences, 0..1. Sensitive to copied phrasing, not just a shared subject. */
export function phraseOverlap(a: string, b: string) {
  const grams = (s: string) => {
    const w = s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
    return new Set(w.slice(2).map((_, i) => w.slice(i, i + 3).join(" ")));
  };
  const x = grams(a), y = grams(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const g of x) if (y.has(g)) both++;
  return both / Math.min(x.size, y.size);
}
/** Words and two-word phrases ranked by how many separate texts use them. */
export function topTerms(texts: string[], limit = 20) {
  const n = new Map<string, number>();
  for (const t of texts) {
    const w = words(t);
    for (const term of new Set([...w, ...w.slice(1).map((x, i) => `${w[i]} ${x}`)])) n.set(term, (n.get(term) ?? 0) + 1);
  }
  const ranked = [...n].filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);
  // A single word that only ever appears inside a listed phrase adds nothing.
  return ranked.filter(([t, c]) => t.includes(" ") || !ranked.some(([p, pc]) => p.includes(" ") && pc >= c && p.split(" ").includes(t))).slice(0, limit).map(([term, count]) => ({ term, count }));
}
/** Text the generator left for a person to replace. */
export const PLACEHOLDER = /\[(?:write|replace|add|example|insert)\b[^\]]*\]/i;
export const wordCount = (s: string) => (s.match(/\S+/g) ?? []).length;
