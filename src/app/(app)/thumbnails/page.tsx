import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton, ActionForm } from "@/components/client";
import { PipelinePage, pickItem } from "@/components/pipeline-page";
import { Empty, Field, Panel, Select, Source, Tag } from "@/components/ui";
import { listAssets } from "@/services/assets";
import { LOCKED } from "@/services/ideas";
import { LAYOUTS, listThumbnails } from "@/services/thumbnails";
import { generateThumbnailsAction, makeThumbnailAction, selectThumbnailAction } from "../../actions";

export const metadata: Metadata = { title: "Thumbnail studio" };
export default async function Thumbnails({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
  const picked = await pickItem("/thumbnails", (await searchParams).item), { item, channel } = picked;
  const frame = { picked, page: "/thumbnails", title: "Thumbnail studio", intro: "Compare several ideas at the size viewers see them, and choose one. It should promise only what the video delivers." };
  if (!item) return <PipelinePage {...frame}>{null}</PipelinePage>;
  const [thumbs, assets] = await Promise.all([listThumbnails(item.id), listAssets(channel.id)]), pics = assets.filter((a) => a.kind === "image"), chosen = thumbs.find((t) => t.selected), locked = LOCKED.includes(item.status);
  const Pic = <Field label="Picture" hint="From your media library. Without one, a graphic is drawn."><select name="assetId" className="input"><option value="">Graphic only</option>{pics.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>;
   
  const Img = ({ id, alt, className = "" }: { id: string; alt: string; className?: string }) => <img src={`/api/media/thumbnail/${id}`} alt={alt} className={`aspect-video rounded-md object-cover ${className}`} />;
  return (
    <PipelinePage {...frame}>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {thumbs.length ? <ul className="grid gap-5 sm:grid-cols-2">{thumbs.map((t) => <li key={t.id} className={`panel overflow-hidden ${t.selected ? "!border-accent" : ""}`}>{Img({ id: t.id, alt: `Thumbnail: ${t.concept.headline}`, className: "w-full !rounded-none" })}<div className="p-4"><div className="flex flex-wrap items-center gap-2"><Source p={t.provenance} /><Tag tone={(t.concept.contrast ?? 0) >= 4.5 ? "ok" : "warn"}>Contrast {t.concept.contrast}:1</Tag><span className="text-xs text-muted">{t.concept.headline.split(/\s+/).length} words</span></div>{t.concept.rationale && <p className="mt-2 text-sm">{t.concept.rationale}</p>}{t.concept.focal && <p className="mt-1 text-sm text-muted">Focal point: {t.concept.focal}</p>}<div className="mt-3">{t.selected ? <span className="text-sm font-semibold text-accent">Chosen</span> : <ActionButton action={selectThumbnailAction} fields={{ itemId: item.id, id: t.id }} disabled={locked}>Choose this one</ActionButton>}</div></div></li>)}</ul> : <Empty title="No thumbnails yet">Generate several concepts, or make your own.</Empty>}
          {chosen && <Panel title="How it looks to viewers" note="Can you read it on a phone?"><div className="flex flex-wrap items-end gap-8"><div className="w-80 max-w-full">{Img({ id: chosen.id, alt: "Home page size", className: "w-full" })}<div className="mt-2 text-sm font-medium">{item.title}</div><div className="text-xs text-muted">{channel.name}</div></div><div className="flex gap-2">{Img({ id: chosen.id, alt: "Suggested video size", className: "w-40" })}<div className="w-32 text-xs">{item.title}</div></div>{Img({ id: chosen.id, alt: "Smallest size", className: "w-20" })}</div><Link className="btn btn-primary mt-5" href={`/seo?item=${item.id}`}>Write the title and description</Link></Panel>}
        </div>
        {!locked && <div className="flex flex-col gap-6"><Panel title="Generate concepts"><ActionForm action={generateThumbnailsAction} className="flex flex-col gap-3"><input type="hidden" name="itemId" value={item.id} />{Pic}<button className="btn btn-primary">Generate concepts</button></ActionForm></Panel>
          <Panel title="Make your own"><ActionForm action={makeThumbnailAction} className="flex flex-col gap-3"><input type="hidden" name="itemId" value={item.id} /><Field label="Headline" hint="Two to five words work best"><input name="headline" required maxLength={80} className="input" /></Field><Field label="Small label"><input name="kicker" maxLength={30} className="input" /></Field><Field label="Layout"><Select name="layout" options={LAYOUTS} /></Field>{Pic}<button className="btn">Make thumbnail</button></ActionForm></Panel></div>}
      </div>
    </PipelinePage>
  );
}
