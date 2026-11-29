/** 0..100 score with one decimal. */
export const score = (n: number) => n.toFixed(1);

/** 0..1 ratio as a whole percentage. */
export const pct = (n: number) => `${Math.round(n * 100)}%`;

export const date = (iso: string) => new Date(iso).toISOString().slice(0, 10);

/** Text colour for a 0..100 score; thresholds are display-only. */
export function tone(n: number): string {
  if (n >= 75) return "text-emerald-700 dark:text-emerald-400";
  if (n >= 50) return "text-amber-700 dark:text-amber-400";
  return "text-rose-700 dark:text-rose-400";
}

export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
