"use client";
import { useState } from "react";
import { saveMetadataAction } from "@/app/actions";
import type { metadata } from "@/db/schema";
import { ActionForm } from "./client";
import { Check, Field, Select } from "./ui";

type Props = { m: typeof metadata.$inferSelect; itemId: string; categories: Record<string, string>; locked: boolean };
export function MetadataForm(p: Props) {
  const { updatedAt: _, ...content } = p.m; void _;
  return <ActionForm action={saveMetadataAction}><Fields key={JSON.stringify(content)} {...p} /></ActionForm>;
}
function Fields({ m, itemId, categories, locked }: Props) {
  const [title, setTitle] = useState(m.title);
  const options = [...new Set([m.title, ...m.titleOptions])];
  return (
    <fieldset disabled={locked} className="flex flex-col gap-4">
      <input type="hidden" name="itemId" value={itemId} />
      <Field label="Title" hint={`${title.length} of 100 characters`}><input name="title" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={100} className="input !text-base font-medium" /></Field>
      {options.length > 1 && <fieldset><legend className="mb-1 text-sm text-muted">Or pick one</legend>{options.map((o) => <label key={o} className="flex items-start gap-2.5 py-1 text-sm"><input type="radio" name="$pick" checked={title === o} onChange={() => setTitle(o)} className="mt-0.5" />{o}</label>)}</fieldset>}
      <Field label="Description" hint="Links, credits, chapters, sources and hashtags are added below it"><textarea name="description" defaultValue={m.description} maxLength={4500} className="input !min-h-40" /></Field>
      <div className="grid gap-4 sm:grid-cols-2"><Field label="Tags" hint="Separated by commas"><textarea name="tags" defaultValue={m.tags.join(", ")} className="input" /></Field><Field label="Hashtags" hint="Up to five"><textarea name="hashtags" defaultValue={m.hashtags.join(", ")} className="input" /></Field>
        <Field label="Pinned comment" hint="You post and pin it yourself in YouTube"><textarea name="pinnedComment" defaultValue={m.pinnedComment} maxLength={1000} className="input" /></Field><Field label="End screen suggestion" hint="Set in YouTube Studio"><textarea name="endScreen" defaultValue={m.endScreen} maxLength={500} className="input" /></Field></div>
      <Field label="Category"><Select name="categoryId" value={m.categoryId} options={categories} /></Field>
      <fieldset className="rounded-lg border border-line p-3"><legend className="px-1 text-sm font-medium">What YouTube needs to know</legend><Check name="containsSyntheticMedia" on={m.containsSyntheticMedia} label="Realistic altered or AI-made content" hint="Required when viewers could mistake it for a real person, place or event" /><Check name="hasPaidPromotion" on={m.hasPaidPromotion} label="Paid promotion" hint="Any sponsorship or endorsement in return for something of value" /><Check name="madeForKids" on={m.madeForKids} label="Made for kids" /></fieldset>
      <button className="btn btn-primary self-start">Save details</button>
    </fieldset>
  );
}
