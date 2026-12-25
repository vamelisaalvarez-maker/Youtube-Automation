import { expect } from "vitest";
export function calendarSafe(rows: { plannedFor: string | null; title: string }[]) {
  expect(new Set(rows.map((r) => r.title)).size).toBe(rows.length);
  expect(rows.every((r) => r.plannedFor)).toBe(true);
}
