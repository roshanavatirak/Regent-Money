import { isSameBank, routeEmail, RoutableBank } from './email-routing';

const bank = (id: string, bankName: string, suffix: string | null, cards: string | null = null): RoutableBank => ({
  id,
  bankName,
  accountNumberSuffix: suffix,
  debitCardSuffixes: cards,
});

const kotak1 = bank('k1', 'Kotak Mahindra Bank', '1234', '9999');
const kotak2 = bank('k2', 'Kotak', '5678');
const hdfc = bank('h1', 'HDFC Bank', '4321');

describe('routeEmail', () => {
  it('routes by account last 4', () => {
    expect(routeEmail([kotak1, kotak2], [kotak1, kotak2], 'Kotak', 'XX5678')).toEqual({ kind: 'routed', bankId: 'k2' });
  });

  it('routes a debit card spend to the card’s account', () => {
    expect(routeEmail([kotak1, kotak2], [kotak1, kotak2], 'Kotak', '9999')).toEqual({ kind: 'routed', bankId: 'k1' });
  });

  it('routes to the only linked account at the bank when the email names none', () => {
    expect(routeEmail([kotak1, hdfc], [kotak1, hdfc], 'Kotak', '')).toEqual({ kind: 'routed', bankId: 'k1' });
  });

  it('is unclear with two linked accounts and no number', () => {
    expect(routeEmail([kotak1, kotak2], [kotak1, kotak2], 'Kotak', undefined)).toEqual({ kind: 'unclear' });
  });

  it('ignores an account the user did not link to this mailbox', () => {
    expect(routeEmail([kotak1], [kotak1, kotak2], 'Kotak', '5678')).toEqual({ kind: 'not_linked' });
  });

  it('ignores a bank with no linked account', () => {
    expect(routeEmail([kotak1], [kotak1, hdfc], 'HDFC', '4321')).toEqual({ kind: 'not_linked' });
  });

  it('uses the only linked account when it has no number saved', () => {
    const blank = bank('k3', 'Kotak', null);
    expect(routeEmail([blank], [blank], 'Kotak', '1111')).toEqual({ kind: 'routed', bankId: 'k3' });
  });

  it('is unclear for an unknown number with a numbered account linked', () => {
    expect(routeEmail([kotak1], [kotak1], 'Kotak', '1111')).toEqual({ kind: 'unclear' });
  });
});

describe('isSameBank', () => {
  it('matches common account names to sender-list banks', () => {
    expect(isSameBank('Kotak Mahindra Bank', 'Kotak')).toBe(true);
    expect(isSameBank('AU Bank', 'AU Small Finance')).toBe(true);
    expect(isSameBank('IDFC FIRST Bank', 'IDFC First')).toBe(true);
    expect(isSameBank('HDFC Bank', 'Kotak')).toBe(false);
    expect(isSameBank(null, 'Kotak')).toBe(false);
  });
});
