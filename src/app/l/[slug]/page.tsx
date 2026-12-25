import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StandaloneForm } from "@/components/standalone-form";
import { Check, Field } from "@/components/ui";
import { db, schema } from "@/db";
import { money } from "@/lib/money";
import { submitLead } from "../../actions";

type P = { params: Promise<{ slug: string }> };
const load = async (p: P) => (await db.select({ o: schema.offers, channel: schema.channels.name }).from(schema.offers).innerJoin(schema.channels, eq(schema.channels.id, schema.offers.channelId)).where(and(eq(schema.offers.slug, (await p.params).slug), eq(schema.offers.status, "live"))))[0];
export async function generateMetadata(p: P): Promise<Metadata> { const x = await load(p); return x ? { title: x.o.name, description: x.o.pitch.slice(0, 160) } : {}; }
export default async function Lead(p: P) {
  const x = await load(p);
  if (!x) notFound();
  return (
    <main className="mx-auto max-w-lg px-4 py-12 sm:py-20">
      <p className="text-muted">{x.channel}</p><h1 className="mt-1">{x.o.name}</h1>
      {x.o.priceMinor != null && <p className="mt-2 font-display text-xl font-semibold">{x.o.priceMinor ? money(x.o.priceMinor, x.o.currency) : "Free"}</p>}
      <p className="mt-4 whitespace-pre-wrap">{x.o.pitch}</p>
      {x.o.url && <a href={x.o.url} rel="noopener noreferrer" className="btn btn-primary mt-5">Get it here</a>}
      <div className="panel mt-8 p-5"><h2 className="mb-4">Ask a question</h2><StandaloneForm action={submitLead} submit="Send" once>
        <input type="hidden" name="slug" value={x.o.slug} />
        <div aria-hidden className="absolute -left-[9999px]"><label>Leave this empty<input name="company_site" tabIndex={-1} autoComplete="off" /></label></div>
        <Field label="Name"><input name="name" required maxLength={120} autoComplete="name" className="input" /></Field>
        <Field label="Email"><input name="email" type="email" required autoComplete="email" className="input" /></Field>
        <Field label="Message"><textarea name="message" maxLength={2000} className="input" /></Field>
        <Check name="consent" label={`${x.channel} may use these details to reply to me.`} hint="They are stored only for this and deleted on request." />
      </StandaloneForm></div>
    </main>
  );
}
