// Makes every data-integrity problem loud (incident 30 Nov: decrypt failures went to a log
// nobody read while users saw ₹0). Each problem is logged as [DATA-ALERT], counted, and, when
// ALERT_WEBHOOK_URL is set (a Slack or Discord incoming webhook), posted there at most once per
// kind every 10 minutes. Only kinds, counts and row ids are recorded: never amounts or names.

import { Injectable, Logger } from '@nestjs/common';

export type DataProblemKind =
  | 'decrypt_failure' // a row could not be decrypted and was left out of a reply
  | 'sync_refused' // a user's key could not load; /sync answered 503
  | 'amountless_row' // a row had no readable amount and was left out
  | 'phone_rejected_sync' // a phone refused a reply (manifest or guard rail)
  | 'canary_failed' // the synthetic canary user's sync failed its own checks
  | 'transfer_rise' // far more self transfers left unlinked today than on a usual day
  | 'epfo_unreadable'; // EPFO SMS that look like a credit or balance but no parser could read (wording changed?)

/** What the self transfer linker did with a row (counted per day, see transferHealth). */
export type TransferEvent = 'linked' | 'mirrored' | 'adopted' | 'ambiguous' | 'unpaired' | 'failed';
const TRANSFER_EVENTS: TransferEvent[] = ['linked', 'mirrored', 'adopted', 'ambiguous', 'unpaired', 'failed'];
/** Left without their other side: a rise in these means the linker is missing transfers. */
const WATCHED: TransferEvent[] = ['ambiguous', 'unpaired', 'failed'];

export interface TransferDay {
  day: string;
  linked: number;
  mirrored: number;
  adopted: number;
  ambiguous: number;
  unpaired: number;
  failed: number;
}

const KEEP_DAYS = 14;
/** A day is a rise when its watched total reaches this many and 3x the usual day. */
const RISE_MIN = 20;
const RISE_FACTOR = 3;
const PROBE_EVERY_MS = 10 * 60 * 1000;

/** The date in India (the users' day), YYYY-MM-DD. */
export const istDayOf = (ms: number) => new Date(ms + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** Is `today` a rise over the days before it? Pure, for tests. */
export function isTransferRise(today: number, earlier: number[]): boolean {
  if (today < RISE_MIN) return false;
  const usual = earlier.length ? earlier.reduce((a, b) => a + b, 0) / earlier.length : 0;
  return today >= RISE_FACTOR * Math.max(usual, RISE_MIN / RISE_FACTOR);
}

export interface DataProblemCount {
  kind: DataProblemKind;
  count: number;
  users: number;
  lastAt: number;
  lastDetail: string;
}

const NOTIFY_EVERY_MS = 10 * 60 * 1000;
const MAX_DETAIL = 300;

@Injectable()
export class DataHealthService {
  private readonly logger = new Logger('DataHealth');
  private readonly counts = new Map<DataProblemKind, { count: number; users: Set<string>; lastAt: number; lastDetail: string }>();
  private readonly lastNotified = new Map<DataProblemKind, number>();

  /** Records one problem. Never throws and never waits on the network. */
  record(kind: DataProblemKind, detail: string, userId?: string | null): void {
    try {
      const text = String(detail || '').slice(0, MAX_DETAIL);
      const entry = this.counts.get(kind) ?? { count: 0, users: new Set<string>(), lastAt: 0, lastDetail: '' };
      entry.count++;
      if (userId && entry.users.size < 10_000) entry.users.add(userId);
      entry.lastAt = Date.now();
      entry.lastDetail = text;
      this.counts.set(kind, entry);

      this.logger.error(`[DATA-ALERT] ${kind}${userId ? ` user=${userId}` : ''}: ${text}`);
      this.notify(kind, text, entry.count, entry.users.size);
    } catch {
      // alerting must never break the request that reported the problem
    }
  }

  private readonly transferDays = new Map<string, TransferDay>();
  private riseAlertedDay = '';
  private unlinkedProbe?: () => Promise<number>;
  private unlinkedCache: { at: number; value: number | null } = { at: 0, value: null };

  /** Counts one linker outcome for today. Never throws. */
  countTransfer(event: TransferEvent, now = Date.now()): void {
    try {
      if (!TRANSFER_EVENTS.includes(event)) return;
      const day = istDayOf(now);
      const entry = this.transferDays.get(day) ?? { day, linked: 0, mirrored: 0, adopted: 0, ambiguous: 0, unpaired: 0, failed: 0 };
      entry[event]++;
      this.transferDays.set(day, entry);
      if (this.transferDays.size > KEEP_DAYS) {
        const oldest = [...this.transferDays.keys()].sort()[0];
        this.transferDays.delete(oldest);
      }
      if (WATCHED.includes(event) && this.riseAlertedDay !== day) {
        const watched = (d: TransferDay) => WATCHED.reduce((n, k) => n + d[k], 0);
        const earlier = [...this.transferDays.values()].filter((d) => d.day < day).map(watched);
        if (isTransferRise(watched(entry), earlier)) {
          this.riseAlertedDay = day;
          this.record('transfer_rise', `${watched(entry)} self transfers left unlinked today (usual day: ${earlier.length ? Math.round(earlier.reduce((a, b) => a + b, 0) / earlier.length) : 'no data yet'})`);
        }
      }
    } catch {
      // counting must never break the save that reported it
    }
  }

  /** How many self transfer rows are unlinked right now (read from the database by SyncService). */
  setUnlinkedTransferProbe(probe: () => Promise<number>) {
    this.unlinkedProbe = probe;
  }

  /** Self transfers for /health/data: per day since this server started, and unlinked now. */
  async transferHealth(now = Date.now()): Promise<{ days: TransferDay[]; unlinkedLast30Days: number | null }> {
    if (this.unlinkedProbe && now - this.unlinkedCache.at > PROBE_EVERY_MS) {
      this.unlinkedCache = { at: now, value: this.unlinkedCache.value };
      try {
        this.unlinkedCache.value = await this.unlinkedProbe();
      } catch (e: any) {
        this.logger.warn(`Unlinked transfer count failed: ${e?.message || e}`);
      }
    }
    const days = [...this.transferDays.values()].sort((a, b) => (a.day < b.day ? 1 : -1));
    return { days, unlinkedLast30Days: this.unlinkedCache.value };
  }

  /** Counts since this server started, for /health/data. */
  summary(): DataProblemCount[] {
    return [...this.counts.entries()].map(([kind, e]) => ({
      kind,
      count: e.count,
      users: e.users.size,
      lastAt: e.lastAt,
      lastDetail: e.lastDetail,
    }));
  }

  private notify(kind: DataProblemKind, detail: string, count: number, users: number) {
    const url = (process.env.ALERT_WEBHOOK_URL || '').trim();
    if (!url) return;
    const now = Date.now();
    if (now - (this.lastNotified.get(kind) ?? 0) < NOTIFY_EVERY_MS) return;
    this.lastNotified.set(kind, now);
    const text = `Regent Money data alert: ${kind} (${count} since start, ${users} users). Latest: ${detail}`;
    // Slack reads `text`, Discord reads `content`
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, content: text }),
      signal: AbortSignal.timeout(5000),
    }).catch((e) => this.logger.warn(`Alert webhook failed: ${e?.message || e}`));
  }
}
