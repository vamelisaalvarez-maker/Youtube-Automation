"use client";
import { useState } from "react";
import type { ActionState } from "@/lib/action";
import { ActionForm } from "./client";
import { Field, Select } from "./ui";

export function TransactionForm({ action, today, currencies, base, revenue, expense, items, rates }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; today: string; currencies: readonly string[]; base: string; revenue: readonly string[]; expense: readonly string[]; items: { id: string; title: string }[]; rates: Record<string, number> }) {
  const [kind, setKind] = useState("revenue"), [cur, setCur] = useState(base);
  const known = cur === base || (rates[cur] && rates[base]);
  return (
    <ActionForm action={action} className="flex flex-col gap-3">
      <Field label="Type"><select name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className="input"><option value="revenue">Revenue received</option><option value="expense">Production cost</option><option value="platform_fee">Platform fee</option></select></Field>
      <Field label="Source"><Select key={kind} name="source" options={kind === "revenue" ? revenue : kind === "expense" ? expense : ["Payment fees", "Marketplace fees", "Taxes withheld", "Other"]} /></Field>
      <div className="grid grid-cols-[1fr_6.5rem] gap-3"><Field label="Amount"><input name="amount" inputMode="decimal" required className="input" placeholder="0.00" /></Field><Field label="Currency"><select name="currency" value={cur} onChange={(e) => setCur(e.target.value)} className="input">{currencies.map((c) => <option key={c}>{c}</option>)}</select></Field></div>
      {cur !== base && <Field label={`${base} for 1 ${cur}`} hint={known ? "Leave empty to use the saved rate" : "No saved rate, so enter the one you got"}><input name="rate" inputMode="decimal" required={!known} className="input" placeholder={known ? (rates[cur] / rates[base]).toPrecision(5) : ""} /></Field>}
      <Field label="Date"><input name="occurredOn" type="date" required defaultValue={today} max={today} className="input" /></Field>
      <Field label="Video" hint="Optional"><select name="itemId" className="input"><option value="">Not linked</option>{items.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}</select></Field>
      <Field label="Note"><input name="description" maxLength={300} className="input" /></Field>
      <button className="btn btn-primary">Record</button>
    </ActionForm>
  );
}
