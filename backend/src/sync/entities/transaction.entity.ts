import { Entity, Column, PrimaryColumn } from 'typeorm';

if (typeof BigInt !== 'undefined' && !(BigInt.prototype as any).toJSON) {
  (BigInt.prototype as any).toJSON = function () {
    return Number(this);
  };
}

@Entity({ name: 'transactions', schema: 'finance' })
export class Transaction {
  @PrimaryColumn({ type: 'text' })
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ type: 'numeric', nullable: true, transformer: {
    to: (value: number) => value,
    from: (value: string) => value ? parseFloat(value) : null
  }})
  amount: number;

  @Column({ type: 'text', nullable: true })
  category: string;

  @Column({ type: 'text', nullable: true })
  merchant: string;

  @Column({ type: 'bigint', nullable: true, transformer: {
    to: (value: number) => value ? String(value) : null,
    from: (value: string) => value ? Number(value) : null
  }})
  timestamp: number;

  @Column({ name: 'bank_profile_id', type: 'text', nullable: true })
  bankProfileId: string | null;

  @Column({ name: 'sms_id', type: 'text', nullable: true })
  smsId: string;

  /** Hash of the SMS text alone; recognises a re-scanned SMS even if the parser output changes. */
  @Column({ name: 'content_id', type: 'text', nullable: true })
  contentId?: string | null;

  /** `notif_<hash>` of the payment-app notification matched to this row (see sms-dedupe.util.ts). */
  @Column({ name: 'notif_id', type: 'text', nullable: true })
  notifId?: string | null;

  /** Every app that announced this payment: "<package>=<notif id> ..." (markNotifSeen). */
  @Column({ name: 'notif_seen', type: 'text', nullable: true })
  notifSeen?: string | null;

  /** The amount is already in the account's balance, for a row seen in a notification (isBalanceMoved). */
  @Column({ name: 'balance_moved', type: 'boolean', nullable: true })
  balanceMoved?: boolean | null;

  /** How this row first reached the app: "app:<package>", "email:gmail", "voice"... (detected-from.util.ts). */
  @Column({ name: 'detected_from', type: 'text', nullable: true })
  detectedFrom?: string | null;

  /** `mail_<hash>` of the bank alert email matched to this row (see sms-dedupe.util.ts, classifyEmail). */
  @Column({ name: 'email_id', type: 'text', nullable: true })
  emailId?: string | null;

  @Column({ name: 'is_anomaly', type: 'boolean', nullable: true })
  isAnomaly: boolean;

  @Column({ name: 'regret_score_id', type: 'text', nullable: true })
  regretScoreId: string;

  @Column({ type: 'text', nullable: true })
  status: string;

  /** The SMS template this came from (smsTemplateKey), so the user's answer can cover the next one */
  @Column({ name: 'template_key', type: 'text', nullable: true })
  templateKey: string | null;

  @Column({ name: 'updated_at', type: 'bigint', transformer: {
    to: (value: number) => value ? String(value) : null,
    from: (value: string) => value ? Number(value) : null
  }})
  updatedAt: number;

  @Column({ name: 'is_deleted', type: 'boolean', default: false })
  isDeleted: boolean;

  @Column({ name: 'enc_amount', type: 'bytea', nullable: true })
  encAmount?: Buffer | null;

  @Column({ name: 'enc_merchant', type: 'bytea', nullable: true })
  encMerchant?: Buffer | null;

  @Column({ name: 'enc_note', type: 'bytea', nullable: true })
  encNote?: Buffer | null;

  @Column({ name: 'merchant_idx', type: 'bytea', nullable: true })
  merchantIdx?: Buffer | null;

  /** Who it was with, from the bank SMS ("vpa:rohit.c@okaxis" / "acct:4821"), encrypted. */
  @Column({ name: 'enc_counterparty', type: 'bytea', nullable: true })
  encCounterparty?: Buffer | null;

  /** The person or merchant the user linked this to on the phone (opaque id). */
  @Column({ name: 'counterparty_id', type: 'text', nullable: true })
  counterpartyId?: string | null;

  /**
   * Links the two sides of a move between the user's own accounts (HDFC → SBI): this debit and
   * the income record in the other account share it. Both are tagged self_transfer.
   */
  @Column({ name: 'transfer_group_id', type: 'text', nullable: true })
  transferGroupId?: string | null;

  /** The other side's account (bank_profile_id) of a self transfer. */
  @Column({ name: 'counter_account_id', type: 'text', nullable: true })
  counterAccountId?: string | null;

  /** 'observed' (seen in SMS, a notification, an import or typed) or 'mirrored' (added by the app). */
  @Column({ name: 'transfer_origin', type: 'varchar', length: 16, nullable: true })
  transferOrigin?: 'observed' | 'mirrored' | null;

  @Column({ name: 'row_version', type: 'bigint', default: 1, transformer: {
    to: (value: bigint | number) => value != null ? String(value) : '1',
    from: (value: string | number) => value != null ? BigInt(value) : 1n
  }})
  rowVersion: bigint;
}
