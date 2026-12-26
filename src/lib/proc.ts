import { spawn } from "node:child_process";

/** Runs a program with an argument array (never through a shell) and returns stdout. */
export function run(cmd: string, args: string[], o: { timeoutMs?: number; cwd?: string } = {}) {
  return new Promise<string>((resolve, reject) => {
    const p = spawn(cmd, args, { cwd: o.cwd, stdio: ["ignore", "pipe", "pipe"], timeout: o.timeoutMs ?? 30 * 60_000, killSignal: "SIGKILL" });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
    p.on("error", (e: NodeJS.ErrnoException) => reject(e.code === "ENOENT" ? new Error(`${cmd} is not installed on this machine`) : e));
    p.on("close", (code, sig) => (code === 0 ? resolve(out) : reject(new Error(`${cmd} failed (${sig ?? code}): ${err.trim().split("\n").slice(-4).join(" | ")}`))));
  });
}
export const ffmpeg = (args: string[], cwd?: string) => run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...args], { cwd });

export async function probe(file: string) {
  const j = JSON.parse(await run("ffprobe", ["-v", "error", "-show_entries", "format=duration,format_name:stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt,color_transfer,color_space,duration", "-of", "json", file], { timeoutMs: 60_000 }));
  type S = { codec_type: string; codec_name: string; width?: number; height?: number; r_frame_rate?: string; pix_fmt?: string; color_transfer?: string; color_space?: string; duration?: string };
  const streams = (j.streams ?? []) as S[];
  return { duration: Number(j.format?.duration ?? 0), format: String(j.format?.format_name ?? ""), video: streams.find((s) => s.codec_type === "video"), audio: streams.find((s) => s.codec_type === "audio") };
}
