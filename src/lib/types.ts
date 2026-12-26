import type { Provenance } from "@/db/schema";
import type { BrollMatch, Grade, Graphic, Layer, Shot } from "./cinema";

export type Brand = {
  primary: string;
  secondary: string;
  background: string;
  text: string;
  tagline: string;
  voiceProvider: "local" | "elevenlabs";
  voiceId: string;
  voiceSpeed: number;
  /** Word -> how to say it. Applied to narration only, never to captions. */
  pronunciations: Record<string, string>;
};
export const DEFAULT_BRAND: Brand = {
  primary: "#F2CF4B", secondary: "#4FB7C9", background: "#1B2433", text: "#F5F7FA", tagline: "",
  voiceProvider: "local", voiceId: "slt", voiceSpeed: 1, pronunciations: {},
};

export type ScoreEntry = { criterion: string; score: number; provenance: Provenance; rationale: string };
export type NicheProfile = {
  audience: string; problems: string[]; landscape: string; demand: string; differentiation: string;
  topics: string[]; affiliateProducts: string[]; sponsorCategories: string[]; digitalProducts: string[];
  effort: string; risks: string[]; rpmNote: string;
};
export type NicheEvidence = {
  query?: string; sampledVideos?: number; medianViews?: number; medianViewsPerDay?: number;
  medianSubscribers?: number; smallChannelShare?: number; recentShare?: number; collectedAt?: string;
  sources: { title: string; url: string }[]; notes: string;
};
export type Brief = {
  primaryKeyword: string; secondaryKeywords: string[]; audience: string; intent: string; problem: string;
  angle: string; videoFormat: string; durationMinutes: number; hook: string; talkingPoints: string[];
  cta: string; monetization: string; complexity: "low" | "medium" | "high"; pillar: string;
};
export const VISUALS = ["title", "bullets", "stat", "quote", "steps", "comparison", "footage", "chart", "timeline", "process"] as const;
export const VISUAL_NAMES: Record<(typeof VISUALS)[number], string> = { title: "Title card", bullets: "Bullet points", stat: "Big number", quote: "Quote", steps: "Steps", comparison: "Comparison", footage: "Footage", chart: "Bar chart", timeline: "Timeline", process: "Process" };
export const TRANSITIONS = ["cut", "fade", "dissolve", "slide", "wipe", "push", "dip"] as const;
export type Scene = {
  heading: string;
  section: string;
  narration: string;
  onScreenText: string[];
  visual: (typeof VISUALS)[number];
  footage: string;
  visualPrompt: string;
  sfx: string;
  editing: string;
  transition: (typeof TRANSITIONS)[number];
  assetId?: string | null;
  voiceAssetId?: string | null;
  sfxAssetId?: string | null;
  /** Production details. Changing them never touches the approved words. */
  shot?: Shot | null;
  /** Shortest time on screen, in seconds. Narration can only make a scene longer. */
  hold?: number | null;
  /** Where the subject is, 0 to 1 from the top left, so a reframed picture keeps it in view. */
  focus?: { x: number; y: number } | null;
  trim?: number | null;
  grade?: Grade | null;
  layers?: Layer[];
  graphics?: Graphic[];
  matches?: BrollMatch[];
  /** Hash of the scene as a person approved it. */
  approved?: string | null;
};
export type ScriptContent = {
  hook: string; scenes: Scene[]; music: string; engagementPrompt: string; cta: string; originalInsight: string;
  sources: { title: string; url: string }[]; needsFactCheck: boolean;
};
export type FactCheck = {
  checkedAt: string; provenance: Provenance;
  claims: { claim: string; verdict: "supported" | "unsupported" | "needs_source" | "opinion"; note: string; sourceUrl: string; resolved: boolean }[];
};
/** What a render was asked for and what went into it. Quality control compares the file against this. */
export type RenderSpec = {
  width: number; height: number; fps: number; codec: "h264" | "h265"; grade: string; captions: boolean; music: string;
  scenes: { scene: number | null; heading: string; start: number; duration: number; visual: string; aiVideo: boolean; upscale: number; loops: boolean; text: string[]; narration: number }[];
  notes: string[];
};
export type QcFinding = { area: "content" | "visuals" | "audio" | "technical"; level: "ok" | "warn" | "fail" | "look"; title: string; detail: string; fix: string; at?: number };
export type QcReport = { at: string; verdict: "pass" | "review" | "fail"; findings: QcFinding[]; measured: Record<string, number | string | null> };
export type TextTrack = { start: number; end: number; text: string }[];
export type ThumbConcept = {
  layout: "split" | "banner" | "badge" | "frame"; headline: string; kicker: string; focal: string; rationale: string;
  assetId?: string | null; contrast?: number;
};
export type ComplianceFinding = {
  rule: string; level: "block" | "warn" | "info"; title: string; why: string; fix: string; policyUrl?: string;
};
export type ReportBody = {
  summary: string;
  sections: { heading: string; text?: string; bullets?: string[]; table?: { head: string[]; rows: (string | number)[][] } }[];
  sources?: { title: string; url: string }[];
  caveat?: string;
};
export type CampaignStats = { views?: number; clicks?: number; conversions?: number; note?: string };
export type Source = { title: string; url: string };
