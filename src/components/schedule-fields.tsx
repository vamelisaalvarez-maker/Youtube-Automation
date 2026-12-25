"use client";
import { useState, useSyncExternalStore } from "react";
import { Check, Field } from "./ui";

const ZONES = Intl.supportedValuesOf("timeZone"), never = () => () => {};
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** Plain choices for common schedules. Anything else stays editable as a cron expression. */
export function ScheduleFields({ cron, timezone, enabled, saved }: { cron: string; timezone: string; enabled: boolean; saved: boolean }) {
  const m = cron.match(/^(\d{1,2}) (\d{1,2}) (\*|1) \* (\*|[0-6])$/);
  const [freq, setFreq] = useState(!m ? "custom" : m[3] === "1" ? "month" : m[4] === "*" ? "day" : m[4]);
  const [time, setTime] = useState(m ? `${m[2].padStart(2, "0")}:${m[1].padStart(2, "0")}` : "08:00"), [raw, setRaw] = useState(cron);
  const [h, min] = time.split(":").map(Number), value = freq === "custom" ? raw : `${min || 0} ${h || 0} ${freq === "month" ? "1" : "*"} * ${/^\d$/.test(freq) ? freq : "*"}`;
  const here = useSyncExternalStore(never, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => timezone), [picked, setTz] = useState(saved ? timezone : ""), tz = picked || here;
  return (
    <>
      <input type="hidden" name="cron" value={value} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Runs"><select className="input" value={freq} onChange={(e) => setFreq(e.target.value)}><option value="day">Every day</option>{DAYS.map((d, i) => <option key={d} value={i}>Every {d}</option>)}<option value="month">First of the month</option><option value="custom">Custom</option></select></Field>
        {freq === "custom" ? <Field label="Cron"><input className="input" value={raw} onChange={(e) => setRaw(e.target.value)} /></Field> : <Field label="At"><input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} /></Field>}
      </div>
      <div className="flex items-end gap-2"><Field label="Time zone" className="flex-1"><select name="timezone" className="input" value={tz} onChange={(e) => setTz(e.target.value)}>{(ZONES.includes(tz) ? ZONES : [tz, ...ZONES]).map((z) => <option key={z}>{z}</option>)}</select></Field><button className="btn">Save</button></div>
      <Check name="enabled" on={enabled} label="On" />
    </>
  );
}
