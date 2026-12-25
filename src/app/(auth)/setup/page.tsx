import { count } from "drizzle-orm";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { StandaloneForm } from "@/components/standalone-form";
import { Field, Select } from "@/components/ui";
import { db, schema } from "@/db";
import { env } from "@/lib/env";
import { CURRENCIES } from "@/lib/money";
import { COUNTRIES, LANGUAGES } from "@/lib/places";
import { setUp } from "../../actions";

export const metadata: Metadata = { title: "Set up" };
export const dynamic = "force-dynamic";
export default async function Setup() {
  const [{ n }] = await db.select({ n: count() }).from(schema.users);
  if (n) redirect("/login");
  const code = !!env().SETUP_TOKEN;
  return <><h1>Set up your desk</h1><p className="mt-1.5 mb-5 text-muted">This creates your owner account and your first channel. Everything else can wait.</p><StandaloneForm action={setUp} submit="Create account and channel">
    {code && <Field label="Setup code" hint="The SETUP_TOKEN value on your server"><input name="token" required className="input" autoComplete="off" /></Field>}
    <Field label="Your name"><input name="name" required maxLength={80} autoComplete="name" className="input" /></Field>
    <Field label="Email"><input name="email" type="email" required autoComplete="username" className="input" /></Field>
    <Field label="Password" hint="At least 10 characters"><input name="password" type="password" required minLength={10} autoComplete="new-password" className="input" /></Field>
    <Field label="Channel name" hint="A working title is fine"><input name="channel" required maxLength={80} className="input" /></Field>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <Field label="Audience country"><Select name="country" options={COUNTRIES} /></Field><Field label="Language"><Select name="language" options={LANGUAGES} /></Field><Field label="Currency"><Select name="currency" options={CURRENCIES} /></Field>
    </div>
  </StandaloneForm></>;
}
