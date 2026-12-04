// Synthetic canary: every 5 minutes the server runs a real full sync for one test account
// (SYNC_CANARY_USER_ID) and checks the reply the way a phone would. A failure raises a
// canary_failed alert, so a broken deploy or a lost key is caught before users notice.
// Does nothing when SYNC_CANARY_USER_ID is not set.

import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SyncService } from './sync.service';
import { buildManifest, toPaise } from './sync-manifest';
import { DataHealthService } from '../health/data-health.service';

/** Problems with a full sync reply, empty when it is what a phone would accept. */
export function canaryProblems(reply: any): string[] {
  const problems: string[] = [];
  const txs: any[] = Array.isArray(reply?.transactions) ? reply.transactions : [];
  const inc: any[] = Array.isArray(reply?.incomeRecords) ? reply.incomeRecords : [];
  const unreadable = (reply?.unreadableTransactionIds?.length ?? 0) + (reply?.unreadableIncomeIds?.length ?? 0);
  if (unreadable > 0) problems.push(`${unreadable} rows could not be read`);
  const blank = [...txs, ...inc].filter((r) => toPaise(r?.amount) === null).length;
  if (blank > 0) problems.push(`${blank} rows have no amount`);
  if (!reply?.manifest) problems.push('reply has no manifest');
  else {
    const expected = buildManifest(txs, inc);
    if (JSON.stringify(expected) !== JSON.stringify(reply.manifest)) problems.push('manifest does not match the rows');
  }
  return problems;
}

@Injectable()
export class SyncCanaryService {
  private readonly logger = new Logger('SyncCanary');
  private running = false;

  constructor(
    private readonly syncService: SyncService,
    @Optional() private readonly dataHealth?: DataHealthService,
  ) {}

  @Cron('*/5 * * * *')
  async run(): Promise<string[] | null> {
    const userId = (process.env.SYNC_CANARY_USER_ID || '').trim();
    if (!userId || this.running) return null;
    this.running = true;
    try {
      const reply = await this.syncService.sync(userId);
      const problems = canaryProblems(reply);
      if (problems.length > 0) this.dataHealth?.record('canary_failed', problems.join('; '), userId);
      return problems;
    } catch (e: any) {
      const problem = `canary sync threw: ${e?.message || e}`;
      this.dataHealth?.record('canary_failed', problem, userId);
      return [problem];
    } finally {
      this.running = false;
    }
  }
}
