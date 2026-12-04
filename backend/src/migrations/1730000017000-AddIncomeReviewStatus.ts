import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Income rows the SMS parser wasn't sure about, and the user's answers per SMS template.
 *
 * income_records.status:
 *  - 'needs_review': an SMS credit with low parser confidence, held back. Its amount was not
 *    added to the balance; "money in" adds it (unless a later stated balance includes it).
 *  - 'needs_review_counted': an older row the phone's newer parser now doubts. Its amount is
 *    already in the balance; "not money in" takes it off like any delete.
 *  - 'cleared' once answered; NULL for every other row.
 * income_records / transactions .template_key: smsTemplateKey of the SMS (a hash of its
 * wording, no numbers).
 * sms_template_rules: money in / not money in / money out / not money out per template,
 * applied to the next SMS and to older rows when the phone re-checks them.
 *
 * SyncService also adds these on startup (IF NOT EXISTS); this records it.
 */
export class AddIncomeReviewStatus1730000017000 implements MigrationInterface {
  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE finance.income_records ADD COLUMN IF NOT EXISTS status TEXT`);
    await q.query(`ALTER TABLE finance.income_records ADD COLUMN IF NOT EXISTS template_key TEXT`);
    await q.query(`ALTER TABLE finance.transactions ADD COLUMN IF NOT EXISTS template_key TEXT`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS finance.sms_template_rules (
        user_id UUID NOT NULL,
        template_key TEXT NOT NULL,
        answer TEXT NOT NULL CONSTRAINT sms_template_rules_answer_check CHECK (answer IN ('money_in', 'not_money_in', 'money_out', 'not_money_out')),
        updated_at BIGINT NOT NULL,
        PRIMARY KEY (user_id, template_key)
      )
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS finance.sms_template_rules`);
    await q.query(`ALTER TABLE finance.transactions DROP COLUMN IF EXISTS template_key`);
    await q.query(`ALTER TABLE finance.income_records DROP COLUMN IF EXISTS template_key`);
    await q.query(`ALTER TABLE finance.income_records DROP COLUMN IF EXISTS status`);
  }
}
