import { writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** The render font ships with the app (SIL Open Font License), so a video looks the same on every machine. */
export const FONT_DIR = path.join(/* turbopackIgnore: true */ process.cwd(), "assets", "fonts");
// Must be set before the first text is drawn: fontconfig reads it once.
if (!process.env.FONTCONFIG_FILE) {
  const file = path.join(os.tmpdir(), `yta-fonts-${process.getuid?.() ?? 0}.conf`);
  try {
    writeFileSync(file, `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>${FONT_DIR.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</dir><include ignore_missing="yes">/etc/fonts/fonts.conf</include><cachedir>${path.join(os.tmpdir(), "yta-fontcache")}</cachedir></fontconfig>`);
    process.env.FONTCONFIG_FILE = file;
  } catch { /* The system fonts still work. */ }
}
export const FONT = "Archivo, DejaVu Sans, Noto Sans, Arial, sans-serif";
