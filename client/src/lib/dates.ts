// Local calendar-date helpers. Dates are stored as YYYY-MM-DD strings in
// the viewer's local timezone, so day grouping never shifts with UTC.

export function toKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function todayKey(): string {
  return toKey(new Date());
}

export function parseKey(key: string): Date {
  return new Date(`${key}T00:00:00`);
}

export function addDays(key: string, n: number): string {
  const d = parseKey(key);
  d.setDate(d.getDate() + n);
  return toKey(d);
}

/** The n consecutive date keys ending at `end`, oldest first. */
export function lastDays(end: string, n: number): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(addDays(end, -i));
  return out;
}

/** Monday (YYYY-MM-DD) of the week containing `key`. */
export function mondayOf(key: string): string {
  const d = parseKey(key);
  const dow = (d.getDay() + 6) % 7; // Mon=0 … Sun=6
  return addDays(key, -dow);
}

export function dayDiff(from: string, to: string): number {
  const ms = parseKey(to).getTime() - parseKey(from).getTime();
  return Math.round(ms / 86400000);
}

/** "12/8" style numeric label — numerals only, no extra words. */
export function displayDate(key: string): string {
  const parts = key.split("-");
  const m = Number(parts[1] ?? 0);
  const d = Number(parts[2] ?? 0);
  return `${m}/${d}`;
}

/** 12 → "12", 12.5 → "12.5" (one decimal max, trailing .0 trimmed). */
export function fmtNum(n: number): string {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}
