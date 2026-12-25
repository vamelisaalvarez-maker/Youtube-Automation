import type { Metadata } from "next";
import Link from "next/link";
import { CircleAlert, CircleCheck } from "lucide-react";
import { ActionButton, CopyButton } from "@/components/client";
import { MetadataForm } from "@/components/metadata-form";
import { PipelinePage, pickItem } from "@/components/pipeline-page";
import { Empty, Panel, Source } from "@/components/ui";
import { clock } from "@/lib/format";
import { LOCKED } from "@/services/ideas";
import { loadPackage } from "@/services/package";
import { listAffiliates, matchLinks } from "@/services/partners";
import { narrationOf } from "@/services/scripts";
import { YT_CATEGORIES, seoAdvice } from "@/services/seo";
import { generateSeoAction, setItemAffiliateAction } from "../../actions";

export const metadata: Metadata = { title: "SEO optimizer" };
export default async function Seo({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
  const picked = await pickItem("/seo", (await searchParams).item), { item, channel } = picked;
  const frame = { picked, page: "/seo", title: "SEO optimizer", intro: "Describe the video the way viewers search for it. A clear, honest title does more than any tag." };
  if (!item) return <PipelinePage {...frame}>{null}</PipelinePage>;
  const [p, links] = await Promise.all([loadPackage(channel.id, item.id), listAffiliates(channel.id)]), m = p.meta, locked = LOCKED.includes(item.status), on = new Set(p.affiliates.map((a) => a.id));
  const fits = p.script ? matchLinks(links.filter((l) => l.active && !on.has(l.id)), narrationOf(p.script.content)) : [];
  return (
    <PipelinePage {...frame}>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0">{m ? <Panel title="Title and description" note={<Source p={m.provenance} />} actions={!locked && <ActionButton action={generateSeoAction} fields={{ itemId: item.id }} confirm="This replaces what is written here. Continue?">Write again</ActionButton>}><MetadataForm key={item.id} m={m} itemId={item.id} categories={YT_CATEGORIES} locked={locked} /></Panel> : <Empty title="Nothing written yet" action={<ActionButton action={generateSeoAction} fields={{ itemId: item.id }} className="btn btn-primary">Write title and description</ActionButton>}>You get several titles to choose from, a description, tags, hashtags, a pinned comment and an end-screen suggestion.</Empty>}</div>
        <div className="flex flex-col gap-6">
          {m && <Panel title="Checks" note="Rules of thumb. They don't promise a ranking."><ul className="flex flex-col gap-2 text-sm">{seoAdvice(m, item.brief.primaryKeyword).map((a) => <li key={a.text} className="flex gap-2">{a.ok ? <CircleCheck className="mt-0.5 size-4 flex-none text-live" aria-label="Good" /> : <CircleAlert className="mt-0.5 size-4 flex-none text-warn" aria-label="Improve" />}{a.text}</li>)}</ul></Panel>}
          <Panel title="Affiliate links in this video" note="The disclosure is added automatically"><ul className="flex flex-col gap-3 text-sm">{p.affiliates.map((l) => <li key={l.id} className="flex items-center justify-between gap-3"><span>{l.product}</span><ActionButton action={setItemAffiliateAction} fields={{ itemId: item.id, linkId: l.id, on: "false" }} disabled={locked}>Remove</ActionButton></li>)}{fits.map(({ link, hits }) => <li key={link.id} className="flex items-center justify-between gap-3"><span>{link.product}<span className="block text-xs text-muted">Suggested: the script covers {hits.join(", ")}</span></span><ActionButton action={setItemAffiliateAction} fields={{ itemId: item.id, linkId: link.id, on: "true" }} disabled={locked}>Add</ActionButton></li>)}</ul>{!p.affiliates.length && !fits.length && <p className="text-sm text-muted">No link matches this script. <Link href="/affiliates" className="link">Manage links</Link></p>}</Panel>
          {m && <Panel title="Final description" note="With chapters, links, credits and sources added" actions={<CopyButton text={p.description} />}><pre className="max-h-96 overflow-auto rounded bg-base p-3 font-sans text-sm break-words whitespace-pre-wrap">{p.description}</pre>{p.render?.chapters?.length ? <p className="mt-2 text-xs text-muted">Chapters come from the final render, starting at {clock(p.render.chapters[0].at)}.</p> : <p className="mt-2 text-xs text-muted">Chapters are added after the final render, if the video has at least three sections.</p>}</Panel>}
          {m && <Link className="btn btn-primary self-start" href={`/publishing?item=${item.id}`}>Go to review</Link>}
        </div>
      </div>
    </PipelinePage>
  );
}
