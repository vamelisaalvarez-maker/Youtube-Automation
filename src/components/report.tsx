import type { ReportBody } from "@/lib/types";
import { Scroll } from "./ui";

export function ReportView({ body }: { body: ReportBody }) {
  return (
    <div className="flex flex-col gap-6">
      {body.summary && <p className="text-[1.05rem]">{body.summary}</p>}
      {body.sections.map((s) => (
        <section key={s.heading}><h3 className="mb-2">{s.heading}</h3>{s.text && <p>{s.text}</p>}
          {s.bullets && <ul className="list-disc pl-5 marker:text-muted">{s.bullets.map((b, i) => <li key={i} className="max-w-[72ch] py-0.5">{b}</li>)}</ul>}
          {s.table && <Scroll><table className="tbl"><thead><tr>{s.table.head.map((h, i) => <th key={i} className={i && typeof s.table!.rows[0]?.[i] === "number" ? "num" : ""}>{h}</th>)}</tr></thead><tbody>{s.table.rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k} className={k && typeof c === "number" ? "num" : ""}>{typeof c === "number" ? c.toLocaleString("en") : c}</td>)}</tr>)}</tbody></table></Scroll>}
        </section>
      ))}
      {!!body.sources?.length && <section><h3>Sources</h3><ul>{body.sources.map((s) => <li key={s.url}><a className="link" href={s.url} target="_blank" rel="noreferrer">{s.title}</a></li>)}</ul></section>}
      {body.caveat && <p className="text-sm text-muted">{body.caveat}</p>}
    </div>
  );
}
