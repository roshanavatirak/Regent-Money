// Pure helpers for payment-notification detection (no native imports, so they're unit-testable).

export interface SourceLike {
  appName: string;
  installed: boolean;
}

/** Installed apps first, then alphabetical. */
export function sortSources<T extends SourceLike>(sources: T[]): T[] {
  return [...sources].sort(
    (a, b) => Number(b.installed) - Number(a.installed) || a.appName.localeCompare(b.appName)
  );
}

/**
 * Payments read vs. notifications that looked like a payment but couldn't be read.
 * Promos, requests, reminders, OTPs and duplicates count as neither.
 */
export function parseRate(stats: Record<string, Record<string, number>>): { parsed: number; missed: number } {
  let parsed = 0;
  let missed = 0;
  for (const outcomes of Object.values(stats)) {
    parsed += outcomes.parsed ?? 0;
    missed += (outcomes.no_direction ?? 0) + (outcomes.no_amount ?? 0) + (outcomes.no_transaction ?? 0);
  }
  return { parsed, missed };
}
