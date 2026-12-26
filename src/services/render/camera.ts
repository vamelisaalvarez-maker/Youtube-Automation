import type { Shot } from "@/lib/cinema";

/**
 * Camera moves over a still picture, as zoompan expressions. Speed eases in and out like a real slider.
 * A long look at one picture is cut into a wide and a tight framing, the way an editor would punch in.
 */
export function cameraMove(move: Shot["movement"], frames: number, focus: { x: number; y: number }, o: { fps: number; punch: boolean; gentle?: boolean }) {
  const e = `(1-cos(PI*on/${Math.max(1, frames)}))/2`, k = o.gentle ? 0.4 : 1, span = (a: number, b: number) => `${(1 + (a - 1) * k).toFixed(4)}+${((b - a) * k).toFixed(4)}*${e}`;
  const beats = o.punch ? Math.round(frames / o.fps / 6.5) : 1, beat = beats > 1 ? `mod(floor(on/${Math.ceil(frames / beats)}),2)` : "0";
  const at = (axis: "x" | "y", share: string) => { const s = axis === "x" ? "iw" : "ih"; return `min(max(${s}*(${share})-${s}/zoom/2,0),${s}-${s}/zoom)`; };
  const slide = (from: number, to: number, axis: "x" | "y") => { const s = axis === "x" ? "iw" : "ih"; return `(${s}-${s}/zoom)*(${from}+${to - from}*${e})`; };
  let z = span(1, 1), x = at("x", String(focus.x)), y = at("y", String(focus.y)), peak = 1;
  if (move === "push_in") { z = span(1, 1.12); peak = 1.12; }
  else if (move === "pull_out") { z = span(1.13, 1); peak = 1.13; }
  else if (move === "pan_right" || move === "pan_left") { z = span(1.14, 1.14); x = move === "pan_right" ? slide(0, 1, "x") : slide(1, 0, "x"); peak = 1.14; }
  else if (move === "tilt_up" || move === "tilt_down") { z = span(1.14, 1.14); y = move === "tilt_up" ? slide(1, 0, "y") : slide(0, 1, "y"); peak = 1.14; }
  else if (move === "dolly") { z = span(1.1, 1.12); x = slide(0.2, 0.8, "x"); peak = 1.12; }
  else if (move === "tracking") { z = span(1.16, 1.16); x = slide(0.1, 0.9, "x"); peak = 1.16; }
  if (beats > 1) { z = `(${z})*(1+0.3*${beat})`; peak *= 1.3; x = `if(${beat},${at("x", String(focus.x))},${x})`; y = `if(${beat},${at("y", String(focus.y))},${y})`; }
  return { z, x, y, peak, cuts: beats };
}
