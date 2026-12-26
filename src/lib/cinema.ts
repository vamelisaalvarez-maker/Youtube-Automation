import { z } from "zod";

/** The studio's shared vocabulary. Safe to import in the browser. Each entry is [name, what it means in a prompt]. */
type Terms = Record<string, readonly [string, string]>;
const keys = <T extends Terms>(t: T) => Object.keys(t) as [keyof T & string, ...(keyof T & string)[]];
export const names = (t: Terms) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v[0]]));

export const ANGLES = {
  wide: ["Wide establishing", "wide establishing shot that shows the whole place"], medium: ["Medium", "medium shot, subject framed from the waist up or at working distance"],
  close: ["Close-up", "close-up that fills the frame with the subject"], extreme_close: ["Extreme close-up", "extreme close-up on one telling detail"],
  over_shoulder: ["Over the shoulder", "over-the-shoulder view, a soft foreground shoulder framing the subject"], aerial: ["Aerial", "high aerial view looking down across the scene"],
  macro: ["Macro", "macro shot showing surface texture"], product: ["Product detail", "product detail shot on a clean surface"],
  environment: ["Environmental", "environmental shot, the subject small within its surroundings"], pov: ["Point of view", "first-person point-of-view shot, hands visible at the edge of frame"],
  interview: ["Interview", "interview framing, subject slightly off centre, eyeline just past the lens"],
} as const satisfies Terms;
export const MOVES = {
  static: ["Locked off", "locked-off camera on a tripod, no camera movement"], push_in: ["Slow push in", "slow steady push in toward the subject"], pull_out: ["Pull out", "slow pull out that reveals the surroundings"],
  dolly: ["Dolly sideways", "smooth sideways dolly with gentle parallax between foreground and background"], pan_right: ["Pan right", "slow pan from left to right"], pan_left: ["Pan left", "slow pan from right to left"],
  tilt_up: ["Tilt up", "slow tilt upward"], tilt_down: ["Tilt down", "slow tilt downward"], tracking: ["Tracking", "camera tracks alongside the moving subject at the same speed"],
} as const satisfies Terms;
export const LIGHTS = {
  soft_window: ["Soft window light", "soft directional window light from one side with gentle falloff"], golden: ["Golden hour", "low warm golden-hour sun with long soft shadows"],
  overcast: ["Overcast daylight", "even overcast daylight, low contrast"], studio: ["Studio three-point", "controlled three-point studio lighting with a soft key and a subtle rim"],
  practical: ["Practical lamps", "warm practical lamps inside the frame against a darker room"], low_key: ["Low-key dramatic", "low-key lighting, one motivated source, deep but detailed shadows"],
  high_key: ["Bright high-key", "bright high-key lighting with a clean background"], blue_hour: ["Blue hour", "cool blue-hour ambient light with a few warm accents"], backlit: ["Backlit", "backlit subject with a soft rim of light and light haze"],
} as const satisfies Terms;
export const LENSES = {
  "24mm": ["24mm wide", "24mm lens, deep focus"], "35mm": ["35mm natural wide", "35mm lens, natural perspective"], "50mm": ["50mm normal", "50mm lens, moderate depth of field"],
  "85mm": ["85mm portrait", "85mm lens, shallow depth of field, smooth background blur"], macro: ["Macro lens", "100mm macro lens, very shallow depth of field"],
} as const satisfies Terms;
export const COMPOSITIONS = {
  thirds: ["Rule of thirds", "subject on a third, open space in the direction it faces"], centered: ["Centred", "symmetrical centred composition"], leading: ["Leading lines", "leading lines drawing the eye to the subject"],
  negative: ["Negative space", "generous negative space on one side, kept clear for a title"], framed: ["Frame within a frame", "subject framed by a doorway, window or foreground element"], layered: ["Layered depth", "clear foreground, middle ground and background layers"],
} as const satisfies Terms;

export const GRADES = {
  natural: ["Cinematic Natural", "true-to-life colour with a soft highlight roll-off"], warm: ["Warm Cinematic", "warm highlights, neutral mid-tones, slightly lifted shadows"], cool: ["Cool Cinematic", "cool shadows, neutral skin tones, restrained saturation"],
  documentary: ["Documentary", "low saturation, honest contrast"], luxury: ["Luxury Commercial", "deep clean blacks, creamy highlights, polished contrast"], dramatic: ["Dramatic Storytelling", "strong contrast with teal shadows and warm highlights"],
} as const satisfies Terms;
export type Grade = keyof typeof GRADES;

export const HOOKS = {
  curiosity: ["Open question", "opens a gap the video really closes"], surprising_fact: ["Surprising fact", "a verified fact that contradicts what viewers expect"], question: ["Direct question", "a question the viewer already asks"],
  problem: ["Relatable problem", "the moment the problem hurts"], discovery: ["Unusual discovery", "something the creator found while doing the work"], demonstration: ["Demonstration", "starts in the middle of doing it"],
  visual: ["Visual opening", "one striking picture and very few words"], promise: ["Useful promise", "what the viewer can do by the end, stated plainly"],
} as const satisfies Terms;
export type HookType = keyof typeof HOOKS;
export const VOICES = {
  conversational: ["Conversational", { speed: 1, stability: 0.5, style: 0.15 }], documentary: ["Documentary", { speed: 0.94, stability: 0.65, style: 0.1 }], educational: ["Educational", { speed: 0.97, stability: 0.6, style: 0.05 }],
  friendly: ["Friendly", { speed: 1.02, stability: 0.45, style: 0.25 }], energetic: ["Energetic", { speed: 1.08, stability: 0.35, style: 0.4 }], calm: ["Calm", { speed: 0.9, stability: 0.75, style: 0 }],
} as const;
export type VoiceStyle = keyof typeof VOICES;
export const MUSIC = { none: "None", ambient: "Soft pad", warm: "Warm keys", pulse: "Steady pulse", tension: "Low tension" } as const;
export const GRAPHICS = { lower_third: "Lower third", keyword: "Keyword", callout: "Callout", subscribe: "Subscribe reminder" } as const;

const pick = <T extends Terms>(t: T, d: keyof T & string) => z.enum(keys(t)).default(d);
/** Everything a crew, or a video generator, needs to make one scene. The scene itself holds the words and the transition. */
export const shotSchema = z.object({
  description: z.string().max(1200).default(""), objective: z.string().max(400).default(""), subject: z.string().max(400).default(""), environment: z.string().max(400).default(""),
  angle: pick(ANGLES, "medium"), movement: pick(MOVES, "static"), lighting: pick(LIGHTS, "soft_window"), palette: z.string().max(200).default(""), composition: pick(COMPOSITIONS, "thirds"), lens: pick(LENSES, "35mm"),
  subjectMotion: z.string().max(300).default(""), backgroundMotion: z.string().max(300).default(""), atmosphere: z.string().max(300).default(""), negative: z.string().max(400).default(""),
  referenceIds: z.array(z.uuid()).max(6).default([]), source: z.enum(["rules", "ai", "manual"]).default("manual"),
});
export type Shot = z.infer<typeof shotSchema>;
export const layerSchema = z.object({ assetId: z.uuid(), at: z.number().min(0).max(600), duration: z.number().min(0.5).max(600), mode: z.enum(["full", "inset"]).default("full") });
export type Layer = z.infer<typeof layerSchema>;
export const graphicSchema = z.object({ kind: z.enum(Object.keys(GRAPHICS) as [keyof typeof GRAPHICS, ...(keyof typeof GRAPHICS)[]]), text: z.string().max(90), sub: z.string().max(120).default(""), at: z.number().min(0).max(600).nullable().default(null) });
export type Graphic = z.infer<typeof graphicSchema>;
export type BrollMatch = { provider: "library" | "pexels" | "openverse"; kind: "image" | "video"; id: string; q: string; title: string; preview: string; license: string; sourceUrl: string; score: number; why: string };

export const FPS = [24, 25, 30, 60] as const;
export const planSchema = z.object({
  preset: z.string().max(40).default("custom"), grade: z.enum(keys(GRADES)).default("natural"), gradeStrength: z.coerce.number().min(0).max(100).default(60), matchExposure: z.boolean().default(true),
  fps: z.coerce.number().refine((n) => (FPS as readonly number[]).includes(n), "Choose 24, 25, 30 or 60").default(30), resolution: z.enum(["1080p", "2160p"]).default("1080p"), codec: z.enum(["h264", "h265"]).default("h264"),
  voiceStyle: z.enum(Object.keys(VOICES) as [VoiceStyle, ...VoiceStyle[]]).default("conversational"), voiceEq: z.boolean().default(true), voiceCompress: z.boolean().default(true), denoise: z.boolean().default(false),
  music: z.string().max(60).default("none"), musicLevel: z.coerce.number().min(0).max(100).default(35), ducking: z.coerce.number().min(0).max(100).default(70), sfxLevel: z.coerce.number().min(0).max(100).default(45),
  animate: z.boolean().default(true), punchIns: z.boolean().default(true), grain: z.boolean().default(false),
  hookType: z.enum(keys(HOOKS)).nullable().default(null), hooks: z.array(z.object({ type: z.enum(keys(HOOKS)), text: z.string(), why: z.string(), simulated: z.boolean() })).default([]),
  shorts: z.array(z.object({ from: z.number().int(), to: z.number().int(), seconds: z.number(), score: z.number(), title: z.string(), why: z.string(), cautions: z.array(z.string()) })).default([]),
  capUsd: z.number().min(0).nullable().default(null),
});
export type Plan = z.infer<typeof planSchema>;
export const planOf = (p: unknown): Plan => planSchema.parse(p ?? {});

/** Direction a preset gives to new scenes, besides its plan settings. */
type Style = { name: string; what: string; plan: Partial<Plan>; light: keyof typeof LIGHTS; lens: keyof typeof LENSES; moves: (keyof typeof MOVES)[]; transition: string; palette: string };
export const PRESETS: Record<string, Style> = {
  documentary: { name: "Premium Documentary", what: "Measured pace, long looks, honest colour", plan: { grade: "documentary", gradeStrength: 70, fps: 24, voiceStyle: "documentary", music: "ambient", musicLevel: 30, grain: true }, light: "overcast", lens: "35mm", moves: ["push_in", "dolly", "static", "pull_out"], transition: "dissolve", palette: "muted earth tones" },
  educational: { name: "Cinematic Educational", what: "Clear diagrams, warm close-ups, steady rhythm", plan: { grade: "natural", gradeStrength: 60, fps: 30, voiceStyle: "educational", music: "warm", musicLevel: 28 }, light: "soft_window", lens: "50mm", moves: ["push_in", "static", "pan_right", "tilt_down"], transition: "dissolve", palette: "soft neutrals with one accent colour" },
  luxury: { name: "Luxury Commercial", what: "Slow, polished product detail", plan: { grade: "luxury", gradeStrength: 75, fps: 24, voiceStyle: "calm", music: "ambient", musicLevel: 40 }, light: "low_key", lens: "85mm", moves: ["dolly", "push_in", "pull_out"], transition: "dip", palette: "black, cream and brushed metal" },
  technology: { name: "Technology and AI", what: "Cool light, precise moves, screen detail", plan: { grade: "cool", gradeStrength: 60, fps: 30, voiceStyle: "conversational", music: "pulse", musicLevel: 32 }, light: "practical", lens: "35mm", moves: ["push_in", "dolly", "pan_left"], transition: "push", palette: "deep blue with cool white" },
  business: { name: "Professional Business", what: "Clean, confident, quick to the point", plan: { grade: "natural", gradeStrength: 50, fps: 30, voiceStyle: "conversational", music: "warm", musicLevel: 25 }, light: "high_key", lens: "50mm", moves: ["static", "push_in", "pan_right"], transition: "cut", palette: "white, navy and natural skin tones" },
  inspirational: { name: "Inspirational Storytelling", what: "Warm light, people and places, a build", plan: { grade: "warm", gradeStrength: 70, fps: 24, voiceStyle: "friendly", music: "warm", musicLevel: 42 }, light: "golden", lens: "85mm", moves: ["push_in", "tracking", "tilt_up", "pull_out"], transition: "dissolve", palette: "amber, soft green and sky blue" },
  faceless: { name: "Faceless Educational Channel", what: "Hands, objects, screens and graphics, no presenter", plan: { grade: "natural", gradeStrength: 55, fps: 30, voiceStyle: "friendly", music: "ambient", musicLevel: 28 }, light: "soft_window", lens: "50mm", moves: ["push_in", "tilt_down", "dolly", "static"], transition: "dissolve", palette: "light wood, paper white and one accent colour" },
};
export const presetOf = (plan: Plan) => PRESETS[plan.preset] ?? PRESETS.educational;
