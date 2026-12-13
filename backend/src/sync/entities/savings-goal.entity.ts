import { Entity, Column, PrimaryColumn } from 'typeorm';

@Entity({ name: 'savings_goals', schema: 'wealth' })
export class SavingsGoal {
  @PrimaryColumn({ type: 'text' })
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ type: 'text', nullable: true })
  name: string;

  @Column({ name: 'target_amount', type: 'numeric', nullable: true, transformer: {
    to: (value: number) => value,
    from: (value: string) => value ? parseFloat(value) : null
  }})
  targetAmount: number;

  @Column({ name: 'current_amount', type: 'numeric', nullable: true, transformer: {
    to: (value: number) => value,
    from: (value: string) => value ? parseFloat(value) : null
  }})
  currentAmount: number;

  @Column({ name: 'target_date', type: 'bigint', nullable: true, transformer: {
    to: (value: number) => value ? String(value) : null,
    from: (value: string) => value ? Number(value) : null
  }})
  targetDate: number | null;

  @Column({ type: 'text', nullable: true })
  status: string;

  @Column({ type: 'text', nullable: true })
  category: string;

  @Column({ name: 'monthly_contribution', type: 'numeric', nullable: true, transformer: {
    to: (value: number) => value,
    from: (value: string) => value ? parseFloat(value) : null
  }})
  monthlyContribution: number;

  @Column({ name: 'expected_return_rate', type: 'numeric', nullable: true, transformer: {
    to: (value: number) => value,
    from: (value: string) => value ? parseFloat(value) : null
  }})
  expectedReturnRate: number;

  @Column({ type: 'text', nullable: true })
  priority: string;

  @Column({ type: 'text', nullable: true })
  color: string;

  @Column({ type: 'text', nullable: true })
  icon: string;

  @Column({ type: 'text', nullable: true })
  strategy: string;

  @Column({ name: 'streak_months', type: 'integer', nullable: true, default: 0 })
  streakMonths: number;

  @Column({ name: 'cover_preset_key', type: 'text', nullable: true })
  coverPresetKey: string;

  @Column({ name: 'cover_image_uri', type: 'text', nullable: true })
  coverImageUri: string;

  /** First real account of keptIn, for app versions that know one account per goal. */
  @Column({ name: 'linked_bank_id', type: 'text', nullable: true })
  linkedBankId: string | null;

  /** Where the money is kept: account ids and/or 'none' (see sync/goal-places.ts). Null on older goals. */
  @Column({ name: 'kept_in', type: 'jsonb', nullable: true })
  keptIn: string[] | null;

  @Column({ name: 'entries', type: 'jsonb', nullable: true, default: () => "'[]'" })
  entries: any[];

  @Column({ name: 'updated_at', type: 'bigint', transformer: {
    to: (value: number) => value ? String(value) : null,
    from: (value: string) => value ? Number(value) : null
  }})
  updatedAt: number;

  @Column({ name: 'is_deleted', type: 'boolean', default: false })
  isDeleted: boolean;
}
