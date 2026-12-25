export const CURRENCIES = ["USD", "PHP", "EUR", "GBP", "AUD", "CAD", "SGD", "INR", "JPY"] as const;
const digits = (c: string) => new Intl.NumberFormat("en", { style: "currency", currency: c }).resolvedOptions().maximumFractionDigits ?? 2;

export function toMinor(amount: string | number, currency: string) {
  const s = String(amount).replace(/,/g, "").trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new RangeError("Enter a positive amount, such as 1250.50");
  return Math.round(Number(s) * 10 ** digits(currency));
}
export const fromMinor = (minor: number, currency: string) => minor / 10 ** digits(currency);
export const money = (minor: number, currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency }).format(fromMinor(minor, currency));
/** Minor units of `from` -> minor units of `base`, at units-of-base-per-unit-of-from. */
export const convert = (minor: number, from: string, base: string, rate: number) =>
  Math.round(fromMinor(minor, from) * rate * 10 ** digits(base));
