/**
 * Self transfers saved before the linker (docs/plans/self-transfer-linking.md, delivery step 3),
 * put into the new shape. Run with scripts/backfill-transfers.js: a dry run first (counts only),
 * then --apply. Running it twice changes nothing the second time.
 *
 * For each user:
 *  1. Groups: one out side and one in side per transfer. Extra rows in the same table leave the
 *     group (so the unique index can be created); a side whose other side is gone leaves it too.
 *  2. Each remaining pair gets counter_account_id (the other side's account) and transfer_origin:
 *     'mirrored' for a side the app added (an app or statement-import entry named "From …" /
 *     "To …" / "Self transfer" whose other side is a real entry), otherwise 'observed'.
 *  3. Double counts: a side the app added that also arrived as its own entry (the other bank's
 *     SMS, saved unlinked). The real entry takes its place in the transfer; the added one is
 *     deleted and its balance effect undone, as if the user had deleted it.
 *  4. Self transfers from the last 90 days that are still unlinked go through the linker.
 */
import type { FieldCipherService } from '../../crypto/field-cipher.service';
import { adjustBankBalanceIn, Ledger, LedgerRowChanges, Queryable, updateLedgerRowIn } from '../ledger-row';
import type { TransferLinker } from './transfer-linker';
import { findMirrorToAdopt, LegRow, TransferOrigin } from './transfer-rules';

export interface GroupRow {
  id: string;
  ledger: Ledger;
  groupId: string;
  bankProfileId: string | null;
  amount: number;
  timestamp: number;
  text: string | null;
  counterAccountId: string | null;
  transferOrigin: TransferOrigin | null;
}

export interface RowFix {
  id: string;
  ledger: Ledger;
  changes: LedgerRowChanges;
  reason: 'extra_in_group' | 'other_side_gone' | 'fill_in';
}

/** Text the app or the statement import gave a side it added itself. */
const ADDED_LABEL = /^(from|to) .+|^self transfer$/i;
const ADDED_ID = /^(tx_manual_|inc_manual_|tx_ocr_|income_ocr_)/;
const looksAdded = (r: GroupRow) => ADDED_ID.test(r.id) && ADDED_LABEL.test(String(r.text || '').trim());

/** Steps 1 and 2 for one user's grouped rows (deleted rows excluded). */
export function planGroupFixes(rows: GroupRow[]): RowFix[] {
  const fixes: RowFix[] = [];
  const groups = new Map<string, GroupRow[]>();
  for (const r of rows) groups.set(r.groupId, [...(groups.get(r.groupId) || []), r]);

  for (const members of groups.values()) {
    const outs = members.filter((r) => r.ledger === 'transactions');
    const ins = members.filter((r) => r.ledger === 'income');
    if (outs.length === 0 || ins.length === 0) {
      for (const r of members) fixes.push({ id: r.id, ledger: r.ledger, changes: { transferGroupId: null, counterAccountId: null }, reason: 'other_side_gone' });
      continue;
    }
    // The pair: the out and in sides closest to each other with the same amount (else closest)
    let best: [GroupRow, GroupRow] = [outs[0], ins[0]];
    let bestScore = Infinity;
    for (const o of outs) {
      for (const i of ins) {
        const score = Math.abs(o.timestamp - i.timestamp) + (Math.abs(o.amount - i.amount) < 0.01 ? 0 : 1e15);
        if (score < bestScore) {
          bestScore = score;
          best = [o, i];
        }
      }
    }
    for (const r of members) {
      if (r !== best[0] && r !== best[1]) {
        fixes.push({ id: r.id, ledger: r.ledger, changes: { transferGroupId: null, counterAccountId: null }, reason: 'extra_in_group' });
      }
    }
    const [o, i] = best;
    // Only one side can be the added one; if both look added, neither is called that
    const oAdded = looksAdded(o) && !looksAdded(i);
    const iAdded = looksAdded(i) && !looksAdded(o);
    for (const [row, other, added] of [[o, i, oAdded], [i, o, iAdded]] as const) {
      const changes: LedgerRowChanges = {};
      if (other.bankProfileId && row.counterAccountId !== other.bankProfileId) changes.counterAccountId = other.bankProfileId;
      if (!row.transferOrigin) changes.transferOrigin = added ? 'mirrored' : 'observed';
      if (Object.keys(changes).length) fixes.push({ id: row.id, ledger: row.ledger, changes, reason: 'fill_in' });
    }
  }
  return fixes;
}

/** The origin each grouped row has once `fixes` are applied (for step 3 in a dry run). */
export function originsAfter(rows: GroupRow[], fixes: RowFix[]): Map<string, TransferOrigin | null> {
  const out = new Map<string, TransferOrigin | null>(rows.map((r) => [r.id, r.transferOrigin]));
  const ungrouped = new Set(fixes.filter((f) => f.changes.transferGroupId === null).map((f) => f.id));
  for (const f of fixes) if (f.changes.transferOrigin) out.set(f.id, f.changes.transferOrigin);
  for (const id of ungrouped) out.delete(id);
  return out;
}

const NOT_A_TRANSFER = /^(salary|interest|cashback|refund|dividend|peer_)/;

/**
 * Step 3: pairs of (added side, real unlinked entry for the same money). `loose` are the user's
 * unlinked live rows near the added sides. Each added side and each real entry is used once.
 */
export function planMerges(mirrors: LegRow[], loose: LegRow[]): Array<{ mirror: LegRow; real: LegRow }> {
  const out: Array<{ mirror: LegRow; real: LegRow }> = [];
  const used = new Set<string>();
  for (const real of [...loose].sort((a, b) => a.timestamp - b.timestamp)) {
    if (real.transferGroupId || real.isDeleted || NOT_A_TRANSFER.test(String(real.category || ''))) continue;
    const mirror = findMirrorToAdopt(real, mirrors.filter((m) => !used.has(m.id)));
    if (!mirror) continue;
    used.add(mirror.id);
    out.push({ mirror, real });
  }
  return out;
}

export interface BackfillDeps {
  db: Queryable & { transaction<T>(run: (m: Queryable) => Promise<T>): Promise<T> };
  cipher: FieldCipherService;
  linker: TransferLinker;
  log: (line: string) => void;
}

export interface BackfillCounts {
  users: number;
  extraInGroup: number;
  otherSideGone: number;
  filledIn: number;
  markedMirrored: number;
  merged: number;
  linked: number;
  mirroredNew: number;
  ambiguous: number;
  unreadable: number;
  failed: number;
}

const LINK_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;
const MERGE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const tableOf = (l: Ledger) => (l === 'transactions' ? 'finance.transactions' : 'finance.income_records');

export class TransferBackfill {
  constructor(private readonly deps: BackfillDeps) {}

  async run(opts: { apply: boolean; userId?: string; now?: number }): Promise<BackfillCounts> {
    const c: BackfillCounts = {
      users: 0, extraInGroup: 0, otherSideGone: 0, filledIn: 0, markedMirrored: 0,
      merged: 0, linked: 0, mirroredNew: 0, ambiguous: 0, unreadable: 0, failed: 0,
    };
    const users: string[] = opts.userId
      ? [opts.userId]
      : (
          await this.deps.db.query(
            `SELECT user_id FROM finance.transactions WHERE is_deleted = false AND (transfer_group_id IS NOT NULL OR category = 'self_transfer')
             UNION
             SELECT user_id FROM finance.income_records WHERE is_deleted = false AND (transfer_group_id IS NOT NULL OR category = 'self_transfer')`,
          )
        ).map((r: any) => String(r.user_id));
    for (const userId of users) {
      c.users++;
      try {
        await this.runUser(userId, opts.apply, opts.now ?? Date.now(), c);
      } catch (e: any) {
        c.failed++;
        this.deps.log(`  user ${userId.slice(0, 8)}…: failed (${e?.message || e})`);
      }
    }
    return c;
  }

  private async runUser(userId: string, apply: boolean, now: number, c: BackfillCounts) {
    const short = `${userId.slice(0, 8)}…`;

    // 1 + 2: groups
    const grouped = await this.loadGrouped(userId, c);
    const fixes = planGroupFixes(grouped);
    for (const f of fixes) {
      if (f.reason === 'extra_in_group') c.extraInGroup++;
      else if (f.reason === 'other_side_gone') c.otherSideGone++;
      else {
        c.filledIn++;
        if (f.changes.transferOrigin === 'mirrored') c.markedMirrored++;
      }
    }
    if (apply) {
      // Rows leaving a group first, so the pair left behind is the only one with that group
      const ordered = [...fixes.filter((f) => f.reason !== 'fill_in'), ...fixes.filter((f) => f.reason === 'fill_in')];
      for (const f of ordered) {
        try {
          await this.deps.db.transaction((m) => this.write(m, userId, f.ledger, f.id, f.changes));
        } catch (e: any) {
          c.failed++;
          this.deps.log(`  ${short} ${f.ledger} ${f.id}: not fixed (${e?.message || e})`);
        }
      }
    }

    // 3: double counts
    const origins = originsAfter(grouped, fixes);
    const byId = new Map(grouped.map((r) => [r.id, r]));
    const mirrors: LegRow[] = [...origins.entries()]
      .filter(([, o]) => o === 'mirrored')
      .map(([id]) => byId.get(id)!)
      .map((r) => ({
        id: r.id,
        kind: r.ledger === 'transactions' ? 'debit' : 'credit',
        amount: r.amount,
        timestamp: r.timestamp,
        bankProfileId: r.bankProfileId,
        transferGroupId: r.groupId,
        transferOrigin: 'mirrored',
      }));
    if (mirrors.length) {
      for (const ledger of ['transactions', 'income'] as const) {
        const ms = mirrors.filter((m) => (ledger === 'transactions' ? m.kind === 'debit' : m.kind === 'credit'));
        if (!ms.length) continue;
        const from = Math.min(...ms.map((m) => m.timestamp)) - MERGE_WINDOW_MS;
        const to = Math.max(...ms.map((m) => m.timestamp)) + MERGE_WINDOW_MS;
        const loose = await this.loadLoose(userId, ledger, from, to, c);
        for (const { mirror, real } of planMerges(ms, loose)) {
          c.merged++;
          this.deps.log(`  ${short} ${ledger}: ${real.id} replaces the added side ${mirror.id}`);
          if (!apply) continue;
          try {
            const m = byId.get(mirror.id)!;
            const partner = grouped.find((r) => r.groupId === m.groupId && r.ledger !== ledger);
            await this.merge(userId, ledger, m, real, partner?.bankProfileId ?? m.counterAccountId);
          } catch (e: any) {
            c.failed++;
            this.deps.log(`  ${short} merge ${mirror.id}: failed (${e?.message || e})`);
          }
        }
      }
    }

    // 4: unlinked self transfers
    for (const ledger of ['transactions', 'income'] as const) {
      const ids: string[] = (
        await this.deps.db.query(
          `SELECT id FROM ${tableOf(ledger)}
            WHERE user_id = $1 AND is_deleted = false AND transfer_group_id IS NULL
              AND category = 'self_transfer' AND timestamp >= $2 ORDER BY timestamp`,
          [userId, now - LINK_WINDOW_MS],
        )
      ).map((r: any) => r.id);
      if (!ids.length) continue;
      const outcomes = await this.deps.linker.linkRows(userId, ledger, ids, { dryRun: !apply, ignoreSwitch: true });
      for (const o of Object.values(outcomes)) {
        if (o === 'linked') c.linked++;
        else if (o === 'mirrored') c.mirroredNew++;
        else if (o === 'ambiguous') c.ambiguous++;
      }
    }
  }

  /** The real entry takes the added side's place; the added side goes, its balance effect undone. */
  private async merge(userId: string, ledger: Ledger, mirror: GroupRow, real: LegRow, counterAccountId: string | null) {
    await this.deps.db.transaction(async (m) => {
      const [a] = await m.query(
        `SELECT transfer_group_id, transfer_origin, is_deleted, bank_profile_id FROM ${tableOf(ledger)} WHERE id = $1 AND user_id = $2 FOR UPDATE`,
        [mirror.id, userId],
      );
      const [b] = await m.query(
        `SELECT transfer_group_id, is_deleted FROM ${tableOf(ledger)} WHERE id = $1 AND user_id = $2 FOR UPDATE`,
        [real.id, userId],
      );
      if (!a || !b || a.is_deleted || b.is_deleted || b.transfer_group_id) return;
      if (a.transfer_group_id !== mirror.groupId || a.transfer_origin !== 'mirrored') return; // changed meanwhile
      await this.write(m, userId, ledger, mirror.id, { isDeleted: true, transferGroupId: null, counterAccountId: null });
      if (a.bank_profile_id) {
        await adjustBankBalanceIn(m, userId, a.bank_profile_id, ledger === 'income' ? -mirror.amount : mirror.amount);
      }
      await this.write(m, userId, ledger, real.id, {
        category: 'self_transfer',
        transferGroupId: mirror.groupId,
        counterAccountId,
        transferOrigin: 'observed',
      });
    });
  }

  private write(m: Queryable, userId: string, ledger: Ledger, id: string, changes: LedgerRowChanges) {
    return updateLedgerRowIn(m, this.deps.cipher, userId, ledger, id, changes, () => {
      throw new Error('row cannot be read');
    });
  }

  private async loadGrouped(userId: string, c: BackfillCounts): Promise<GroupRow[]> {
    const out: GroupRow[] = [];
    for (const ledger of ['transactions', 'income'] as const) {
      const rows = await this.deps.db.query(
        `SELECT id, transfer_group_id, bank_profile_id, amount, timestamp, counter_account_id, transfer_origin,
                row_version, enc_amount, ${ledger === 'transactions' ? 'enc_merchant' : 'enc_source'} AS enc_text, enc_note,
                ${ledger === 'transactions' ? 'merchant' : 'source'} AS text_field
           FROM ${tableOf(ledger)} WHERE user_id = $1 AND is_deleted = false AND transfer_group_id IS NOT NULL`,
        [userId],
      );
      for (const r of rows) {
        const read = await this.read(userId, ledger, r);
        if (!read) {
          c.unreadable++;
          continue;
        }
        out.push({
          id: r.id,
          ledger,
          groupId: r.transfer_group_id,
          bankProfileId: r.bank_profile_id ?? null,
          amount: read.amount,
          timestamp: Number(r.timestamp),
          text: read.text,
          counterAccountId: r.counter_account_id ?? null,
          transferOrigin: r.transfer_origin ?? null,
        });
      }
    }
    // A group with an unreadable member is left alone: its pair can't be judged
    const unreadableGroups = new Set<string>();
    const readable = new Set(out.map((r) => r.id));
    for (const ledger of ['transactions', 'income'] as const) {
      const all = await this.deps.db.query(
        `SELECT id, transfer_group_id FROM ${tableOf(ledger)} WHERE user_id = $1 AND is_deleted = false AND transfer_group_id IS NOT NULL`,
        [userId],
      );
      for (const r of all) if (!readable.has(r.id)) unreadableGroups.add(r.transfer_group_id);
    }
    return out.filter((r) => !unreadableGroups.has(r.groupId));
  }

  private async loadLoose(userId: string, ledger: Ledger, from: number, to: number, c: BackfillCounts): Promise<LegRow[]> {
    const rows = await this.deps.db.query(
      `SELECT id, bank_profile_id, amount, timestamp, category, sms_id, row_version, enc_amount,
              ${ledger === 'transactions' ? 'enc_merchant' : 'enc_source'} AS enc_text, enc_note,
              ${ledger === 'transactions' ? 'merchant' : 'source'} AS text_field
         FROM ${tableOf(ledger)}
        WHERE user_id = $1 AND is_deleted = false AND transfer_group_id IS NULL AND timestamp BETWEEN $2 AND $3`,
      [userId, from, to],
    );
    const out: LegRow[] = [];
    for (const r of rows) {
      const read = await this.read(userId, ledger, r);
      if (!read) {
        c.unreadable++;
        continue;
      }
      const sms = String(r.sms_id || '');
      out.push({
        id: r.id,
        kind: ledger === 'transactions' ? 'debit' : 'credit',
        amount: read.amount,
        timestamp: Number(r.timestamp),
        bankProfileId: r.bank_profile_id ?? null,
        category: r.category ?? null,
        referenceId: sms.startsWith('ref_') ? sms.slice(4) : null,
      });
    }
    return out;
  }

  private async read(userId: string, ledger: Ledger, r: any): Promise<{ amount: number; text: string | null } | null> {
    if (!r.enc_amount) {
      const amount = Math.abs(Number(r.amount));
      return Number.isFinite(amount) ? { amount, text: r.text_field ?? null } : null;
    }
    try {
      const rowVersion = BigInt(String(r.row_version ?? 1));
      const d: any =
        ledger === 'transactions'
          ? await this.deps.cipher.decryptTransactionFields(userId, { id: r.id, encAmount: r.enc_amount, encMerchant: r.enc_text, encNote: r.enc_note, rowVersion } as any)
          : await this.deps.cipher.decryptIncomeFields(userId, { id: r.id, encAmount: r.enc_amount, encSource: r.enc_text, encNote: r.enc_note, rowVersion } as any);
      const amount = Math.abs(Number(d.amount));
      if (!Number.isFinite(amount)) return null;
      return { amount, text: (ledger === 'transactions' ? d.merchant : d.source) ?? null };
    } catch {
      return null;
    }
  }
}
