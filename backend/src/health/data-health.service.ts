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
  | 'canary_failed'; // the synthetic canary user's sync failed its own checks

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
