"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useJobs } from "./client";
import { Check, Field, Select } from "./ui";

const LICENSES = { own: "I made it", permission: "I have written permission", licensed: "I bought or hold a licence", public: "Public domain or CC0" };
/** Streams one file with progress. Rights have to be stated before anything is stored. */
export function Upload({ itemId, scene, slot, accept = "image/*,video/*,audio/*", audioKind }: { itemId?: string; scene?: number; slot?: "assetId" | "voiceAssetId" | "sfxAssetId"; accept?: string; audioKind?: "voice" | "music" | "sfx" }) {
  const { channelId } = useJobs(), router = useRouter();
  const [state, set] = useState<{ pct?: number; error?: string; done?: string }>({});
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => {
      e.preventDefault();
      const form = e.currentTarget, fd = new FormData(form), f = fd.get("file") as File;
      if (!f?.size) return set({ error: "Choose a file first." });
      if (f.size > 500 * 1024 * 1024) return set({ error: "Files can be up to 500 MB." });
      const q = new URLSearchParams({ channel: channelId, name: f.name.slice(0, 200), license: String(fd.get("license")), attribution: String(fd.get("attribution") ?? ""), ai: fd.get("ai") ? (fd.get("realistic") ? "realistic" : "illustration") : "no", audioKind: String(fd.get("audioKind") ?? audioKind ?? "voice") });
      if (itemId) q.set("item", itemId);
      if (scene != null && slot) { q.set("scene", String(scene)); q.set("slot", slot); }
      const x = new XMLHttpRequest();
      x.open("POST", `/api/upload?${q}`);
      x.upload.onprogress = (p) => set({ pct: Math.round((p.loaded / p.total) * 100) });
      x.onload = () => { if (x.status < 300) { set({ done: `Uploaded ${f.name}` }); form.reset(); router.refresh(); } else { let m = "The upload failed."; try { m = JSON.parse(x.responseText).error; } catch { /* keep the general message */ } set({ error: m }); } };
      x.onerror = () => set({ error: "The connection was lost. Try again." });
      set({ pct: 0 });
      x.send(f);
    }}>
      <input type="file" name="file" accept={accept} required aria-label="File" className="input !py-1.5 file:mr-3 file:rounded file:border-0 file:bg-raised file:px-2.5 file:py-1 file:text-ink" />
      {!audioKind && accept.includes("audio") && !slot && <Field label="If it is audio, it is"><Select name="audioKind" options={{ music: "Music", voice: "Narration", sfx: "Sound effect" }} /></Field>}
      <Field label="Your rights to this file"><select name="license" required defaultValue="" className="input"><option value="" disabled>Choose one</option>{Object.entries(LICENSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <Field label="Credit line" hint="Added to the description when the licence asks for it"><input name="attribution" maxLength={500} className="input" /></Field>
      <div><Check name="ai" label="Made with AI" /><Check name="realistic" label="It looks or sounds like a real person, place or event" hint="With AI, YouTube then requires a disclosure. Never upload a real person's cloned voice or likeness without their permission." /></div>
      <button className="btn btn-primary" disabled={state.pct != null}>{state.pct != null ? `Uploading ${state.pct}%` : "Upload"}</button>
      <p role="status" className={`text-sm empty:hidden ${state.error ? "text-bad" : "text-live"}`}>{state.error ?? state.done}</p>
    </form>
  );
}
