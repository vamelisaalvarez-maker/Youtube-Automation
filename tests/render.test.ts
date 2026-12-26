import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { probe } from "@/lib/proc";
import { DEFAULT_BRAND, type Scene } from "@/lib/types";
import { applyPronunciations, wordsFromAlignment } from "@/providers/voice";
import { produce } from "@/services/render";
import { cardSvg, fit, textWidth } from "@/services/render/cards";
import { alignWords, buildTimeline, toAss, toCaptions, toChapters, toSrt } from "@/services/render/timeline";

const scene = (p: Partial<Scene> = {}): Scene => ({ heading: "One step", section: "Main", narration: "This is a short line.", onScreenText: ["Point one", "Point two"], visual: "bullets", footage: "", visualPrompt: "", sfx: "", editing: "", transition: "fade", ...p });

describe("timeline", () => {
  it("gives a dissolve twice the time of a fade", () => { const len = (transition: "fade" | "dissolve") => buildTimeline([{ duration: 5, transition: "cut" }, { duration: 5, transition }]).clips[1].overlap; expect(len("dissolve")).toBeCloseTo(len("fade") * 2); });
  it("overlaps transitions and not cuts", () => {
    const t = buildTimeline([{ duration: 4, transition: "fade" }, { duration: 4, transition: "fade" }, { duration: 4, transition: "cut" }]);
    expect(t.clips.map((c) => c.start)).toEqual([0, 3.5, 7.5]);
    expect(t.duration).toBe(11.5);
  });
  it("keeps the transition shorter than a very short clip", () => {
    const t = buildTimeline([{ duration: 0.6, transition: "cut" }, { duration: 0.6, transition: "fade" }]);
    expect(t.clips[1].overlap).toBeCloseTo(0.2);
  });
  it("captions cover all words, in order, inside the speech", () => {
    const text = "First sentence here. Then a second, rather longer sentence follows it.";
    const c = toCaptions(alignWords(text, 6), 10, 26);
    expect(c.map((x) => x.text).join(" ")).toBe(text);
    expect(c[0].start).toBe(10);
    expect(c.at(-1)!.end).toBeCloseTo(16);
    for (const [i, x] of c.entries()) { expect(x.text.length).toBeLessThanOrEqual(26); if (i) expect(x.start).toBeGreaterThanOrEqual(c[i - 1].end - 1e-9); }
  });
  it("uses measured times but the script's spelling", () => {
    const m = wordsFromAlignment({ characters: [..."ess cue el"], character_start_times_seconds: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], character_end_times_seconds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] });
    expect(m).toEqual([{ text: "ess", start: 0, end: 3 }, { text: "cue", start: 4, end: 7 }, { text: "el", start: 8, end: 10 }]);
    expect(alignWords("SQL", 12, m)).toEqual([{ text: "SQL", start: 0, end: 10 }]);
  });
  it("formats SRT and neutralizes ASS control characters", () => {
    expect(toSrt([{ start: 3599.9996, end: 3601.5, text: "Hi" }])).toContain("01:00:00,000 --> 01:00:01,500");
    expect(toAss([{ start: 0, end: 1, text: "{\\b1}x" }], [1920, 1080])).toContain("(/b1)x");
  });
  it("drops chapters YouTube would ignore", () => {
    expect(toChapters([{ heading: "A", start: 2 }, { heading: "B", start: 6 }, { heading: "C", start: 20 }, { heading: "D", start: 45 }], 90)).toEqual([{ at: 0, title: "A" }, { at: 20, title: "C" }, { at: 45, title: "D" }]);
    expect(toChapters([{ heading: "A", start: 0 }, { heading: "B", start: 30 }], 60)).toEqual([]);
  });
});
describe("cards", () => {
  it("escapes text and fits long words", () => {
    expect(cardSvg(scene({ heading: `<script>&"` }), 960, 540, DEFAULT_BRAND)).not.toContain("<script>");
    const f = fit("Supercalifragilisticexpialidocious", { w: 200, h: 300, max: 80, min: 12 });
    expect(Math.max(...f.lines.map((l) => textWidth(l, f.size)))).toBeLessThanOrEqual(200);
  });
  it("replaces whole words only when applying pronunciations", () => {
    expect(applyPronunciations("SQL and NoSQL, SQL.", { SQL: "sequel" })).toBe("sequel and NoSQL, sequel.");
  });
});
describe("rendering", () => {
  it.each([["16:9", [640, 360]], ["9:16", [360, 640]]] as const)("makes a playable %s video with speech, captions, music and effects", async (aspect, size) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "yta-r-"));
    const r = await produce({
      dir, size: [...size], brand: DEFAULT_BRAND, channelId: "00000000-0000-4000-8000-000000000000", channelName: "Test", title: "T", progress: async () => {},
      scenes: [scene({ visual: "title", sfx: "whoosh" }), scene({ transition: "slide", visual: "comparison" }), scene({ transition: "cut", visual: "stat", onScreenText: ["42%", "of nothing: it's a test"] }), scene({ narration: "", transition: "wipe", visual: "quote", sfx: "pop" })],
      o: { aspect, quality: "draft", burnCaptions: true, music: "ambient", introOutro: true },
    });
    const p = await probe(r.file);
    expect([p.video?.width, p.video?.height, p.video?.codec_name, p.audio?.codec_name]).toEqual([...size, "h264", "aac"]);
    expect(r.captions).toHaveLength(3);
    expect(r.captions.at(-1)!.end).toBeLessThan(p.duration);
  });
});
