"use client";
import { useState } from "react";
import { publishAction } from "@/app/actions";
import { ActionForm, DateTimeInput } from "./client";
import { Field } from "./ui";

export function PublishForm({ itemId, connected, title, demo, video }: { itemId: string; connected: boolean; title?: string; demo: boolean; video: string }) {
  const [when, setWhen] = useState("now"), [vis, setVis] = useState("private");
  return (
    <ActionForm action={publishAction} className="flex flex-col gap-3">
      <input type="hidden" name="itemId" value={itemId} />
      <div className="flex gap-5 text-sm">{[["now", "Upload now"], ["schedule", "Schedule"]].map(([v, l]) => <label key={v} className="flex items-center gap-2"><input type="radio" name="when" value={v} checked={when === v} onChange={() => setWhen(v)} />{l}</label>)}</div>
      {when === "schedule" ? <><Field id="publish-at" label="Goes public at"><DateTimeInput id="publish-at" name="publishAt" required /></Field><input type="hidden" name="visibility" value="public" /></> : <label className="block"><span className="mb-1 block text-sm font-medium">Visibility</span><select name="visibility" value={vis} onChange={(e) => setVis(e.target.value)} className="input"><option value="private">Private, only you</option><option value="unlisted">Unlisted, anyone with the link</option><option value="public">Public</option></select></label>}
      <div className="flex flex-wrap gap-2">
        <button name="mode" value="live" className="btn btn-primary" disabled={!connected} data-confirm={`${when === "schedule" ? "Upload and schedule" : `Upload as ${vis}`}: "${video}"${title ? ` to ${title}` : ""}?`}>{when === "schedule" ? "Schedule on YouTube" : "Upload to YouTube"}</button>
        <button name="mode" value="simulated" className="btn" formNoValidate={when === "now"}>Practice run</button>
      </div>
      {!connected && <p className="text-sm text-muted">{demo ? "The demo channel can't publish." : "Uploading is unavailable until YouTube is connected in Settings."} A practice run checks every step and sends nothing.</p>}
    </ActionForm>
  );
}
