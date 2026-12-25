// Runs the website and the background worker together. Stops both when either one ends.
import { spawn } from "node:child_process";
const mode = process.argv[2] === "dev" ? "dev" : "start";
const kids = [["npm", ["run", mode]], ["npm", ["run", "worker"]]].map(([c, a]) => spawn(c, a, { stdio: "inherit", shell: process.platform === "win32" }));
let ending = false;
const end = (code) => { if (ending) return; ending = true; for (const k of kids) k.kill("SIGTERM"); process.exitCode = code; };
for (const k of kids) k.on("exit", (code) => end(code ?? 1));
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => end(0));
