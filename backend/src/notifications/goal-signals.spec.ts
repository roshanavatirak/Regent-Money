import { SignalsService } from './signals.service';

/** Goals and accounts as the database answers: the `where` decides what is read. */
function make(goals: any[], banks: any[] = []) {
  const table = (rows: any[]) => ({
    find: jest.fn(async ({ where }: any) => rows.filter((r) => Object.entries(where).every(([k, v]) => typeof v === 'object' || r[k] === v))),
  });
  const svc: any = Object.create(SignalsService.prototype);
  svc.logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
  svc.goalRepository = table(goals);
  svc.bankRepository = table(banks);
  for (const r of ['transactionRepository', 'budgetRepository', 'incomeRepository']) svc[r] = table([]);
  return svc;
}

const bike = { id: 'g_bike', userId: 'u1', name: 'New Motorbike', targetAmount: 200000, currentAmount: 182000, isDeleted: true };
const trip = { id: 'g_trip', userId: 'u1', name: 'Goa Trip', targetAmount: 100, currentAmount: 60, isDeleted: false };

describe('goal messages', () => {
  it('are never made for a deleted goal', async () => {
    const list = await make([bike, trip]).computeSignalsForUser({ id: 'u1', name: 'A' });
    const names = list.filter((c: any) => c.deepLink === 'goals').map((c: any) => [c.facts.goalId, c.facts.goalName]);
    expect(names).toEqual([['g_trip', 'Goa Trip']]);
  });

  it('a deleted account is not counted as money available', async () => {
    const svc = make([], [{ id: 'b1', userId: 'u1', currentBalance: 500, isDeleted: true }]);
    await svc.computeSignalsForUser({ id: 'u1', name: 'A' });
    expect(svc.bankRepository.find).toHaveBeenCalledWith({ where: { userId: 'u1', isDeleted: false } });
  });

  it('already sent leave the inbox with their goal; everything else stays', async () => {
    const note = (id: string, facts: any, deepLink = 'goals') => ({ id, payload: { deepLink, numbersUsed: facts } });
    const inbox = [
      note('old_bike', { goalName: 'New Motorbike' }),
      note('new_bike', { goalId: 'g_bike', goalName: 'New Motorbike' }),
      note('old_trip', { goalName: 'Goa Trip' }),
      note('renamed', { goalId: 'g_trip', goalName: 'Old name' }),
      note('bill', { amount: 5 }, 'home'),
      { id: 'plain', payload: null },
    ];
    const svc = make([bike, trip]);
    expect((await svc.withoutDeletedGoals('u1', inbox)).map((n: any) => n.id)).toEqual(['old_trip', 'renamed', 'bill', 'plain']);

    svc.goalRepository.find = jest.fn(async () => { throw new Error('db down'); });
    expect(await svc.withoutDeletedGoals('u1', inbox)).toHaveLength(6);
  });
});
