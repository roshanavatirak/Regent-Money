import { NOT_LINKED, freeInAccount, heldByPlace, parsePlaces, placeIncreases, placeOfEntry, placesOf, primaryAccount } from './goal-places';

const e = (id: string, amount: number, type: string, bankId?: string | null) => ({ id, amount, at: '2026-12-01', type, bankId });

describe('goal places', () => {
  it('reads older goals by their one account', () => {
    expect(placesOf({ id: 'g', linked_bank_id: 'bob' })).toEqual(['bob']);
    expect(placesOf({ id: 'g' })).toEqual([]);
    expect(placesOf({ id: 'g', kept_in: ['sbi', 'cash_1'], linked_bank_id: 'sbi' })).toEqual(['sbi', 'cash_1']);
  });

  it('one place holds everything, whatever the entries say', () => {
    const goal = { id: 'g', keptIn: ['bob'], entries: [e('a', 10000, 'save', 'sbi'), e('b', 5000, 'save')] };
    expect(heldByPlace(goal)).toEqual({ bob: 15000 });
  });

  it('several places: each entry in its own; untagged ones in the first', () => {
    const goal = {
      id: 'g',
      keptIn: ['bob', 'cash_1', NOT_LINKED],
      entries: [e('o', 15000, 'opening'), e('a', 10000, 'save', 'cash_1'), e('b', 2000, 'withdraw', 'cash_1'), e('c', 3000, 'save', NOT_LINKED)],
    };
    expect(heldByPlace(goal)).toEqual({ bob: 15000, cash_1: 8000, none: 3000 });
    expect(placeOfEntry(['bob', 'cash_1'], { bankId: 'gone' })).toBe('bob');
  });

  it('an account is never over-allocated: free money counts every goal kept there', () => {
    const goals = [
      { id: 'g1', keptIn: ['bob', 'sbi'], entries: [e('a', 20000, 'save', 'bob'), e('b', 5000, 'save', 'sbi')] },
      { id: 'g2', linked_bank_id: 'bob', entries: [e('c', 7000, 'save')] },
    ];
    expect(freeInAccount(30000, goals, 'bob')).toBe(3000);
    expect(freeInAccount(4000, goals, 'sbi')).toBe(0);
  });

  it('dropping an account moves its share to the first place, and that must fit', () => {
    const goal = { id: 'g', keptIn: ['bob', 'sbi'], entries: [e('a', 20000, 'save', 'bob'), e('b', 5000, 'save', 'sbi')] };
    expect(placeIncreases(goal, ['bob'])).toEqual({ bob: 5000 });
    expect(placeIncreases(goal, ['bob', 'sbi', 'cash_1'])).toEqual({});
    expect(placeIncreases(goal, [])).toEqual({});
  });

  it('parses a places list; only "not linked" is not linked', () => {
    expect(parsePlaces(['bob', 'bob', NOT_LINKED])).toEqual(['bob', NOT_LINKED]);
    expect(parsePlaces([NOT_LINKED])).toEqual([]);
    expect(typeof parsePlaces('bob')).toBe('string');
    expect(primaryAccount([NOT_LINKED, 'sbi'])).toBe('sbi');
  });
});
