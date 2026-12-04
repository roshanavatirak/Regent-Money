import { Entity, Column, PrimaryColumn, Unique } from 'typeorm';

/**
 * "Always use this account for Swiggy": set from the global scan's account picker, so later
 * scans put that merchant in the same account without asking.
 */
@Entity({ name: 'scan_account_rules', schema: 'finance' })
@Unique(['userId', 'merchantNormalized'])
export class ScanAccountRule {
  @PrimaryColumn({ type: 'text' })
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ name: 'merchant_normalized', type: 'text' })
  merchantNormalized: string;

  @Column({ name: 'bank_profile_id', type: 'text' })
  bankProfileId: string;

  @Column({ name: 'updated_at', type: 'bigint', transformer: {
    to: (value: number) => value ? String(value) : null,
    from: (value: string) => value ? Number(value) : null
  }})
  updatedAt: number;
}
