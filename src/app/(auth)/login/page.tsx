import { count } from "drizzle-orm";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { StandaloneForm } from "@/components/standalone-form";
import { Field } from "@/components/ui";
import { db, schema } from "@/db";
import { currentUser } from "@/lib/auth";
import { signIn } from "../../actions";

export const metadata: Metadata = { title: "Sign in" };
export default async function Login() {
  if (await currentUser()) redirect("/");
  const [{ n }] = await db.select({ n: count() }).from(schema.users);
  if (!n) redirect("/setup");
  return <><h1 className="mb-5">Sign in</h1><StandaloneForm action={signIn} submit="Sign in">
    <Field label="Email"><input name="email" type="email" autoComplete="username" required className="input" /></Field>
    <Field label="Password"><input name="password" type="password" autoComplete="current-password" required className="input" /></Field>
  </StandaloneForm><p className="mt-4 text-sm text-muted">Forgot your password? The owner can remove and add your account again. Owners can reset theirs on the server, as described in the README.</p></>;
}
