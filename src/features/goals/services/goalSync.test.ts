import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mapServerGoal, toGoalPatchBody } from './goalSync';
import { migrateGoalsV1toV2 } from './goalsMigration';

const TODAY = new Date('2026-12-09T12:00:00Z');

describe('Goal linked account survives reloads', () => {
  it('keeps linkedBankId through the startup migration', () => {
    const [g] = migrateGoalsV1toV2(
      [{ id: 'g1', name: 'Bike', targetAmount: 200000, targetDate: '2027-02', linkedBankId: 'bank_1', entries: [] }],
      TODAY,
    );
    assert.equal(g.linkedBankId, 'bank_1');
  });

  it('keeps it across repeated migrations (every app start)', () => {
    let goals: any[] = [{ id: 'g1', name: 'Bike', targetAmount: 200000, linkedBankId: 'bank_1', milestoneStep: 50000 }];
    for (let i = 0; i < 3; i++) goals = migrateGoalsV1toV2(goals, TODAY);
    assert.equal(goals[0].linkedBankId, 'bank_1');
    assert.equal(goals[0].milestoneStep, 50000);
  });

  it('reads the linked account from the server, snake or camel case', () => {
    assert.equal(mapServerGoal({ id: 'g1', linked_bank_id: 'bank_1' }).linkedBankId, 'bank_1');
    assert.equal(mapServerGoal({ id: 'g1', linkedBankId: 'bank_2' }).linkedBankId, 'bank_2');
  });

  it('leaves out an empty server link so a local link is not wiped', () => {
    const mapped = mapServerGoal({ id: 'g1', linkedBankId: null, monthlyContribution: null });
    assert.equal('linkedBankId' in mapped, false);
    assert.equal('monthlyContribution' in mapped, false);
  });

  it('reads history amounts as numbers', () => {
    const mapped = mapServerGoal({ id: 'g1', entries: [{ id: 'e1', amount: '12000', type: 'save', at: '2026-12-01' }] });
    assert.equal(mapped.entries[0].amount, 12000);
  });
});

describe('Goal updates sent to the server', () => {
  it('sends an unlink as null so the server clears it', () => {
    assert.deepEqual(toGoalPatchBody({ linkedBankId: undefined }), { linkedBankId: null });
  });

  it('drops other undefined fields and keeps real values', () => {
    assert.deepEqual(toGoalPatchBody({ name: undefined, linkedBankId: 'bank_1', targetAmount: 5 }), {
      linkedBankId: 'bank_1',
      targetAmount: 5,
    });
  });
});
