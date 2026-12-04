import { buildManifest, idsHash, toPaise } from './sync-manifest';

describe('Sync manifest', () => {
  it('shared vector: the same as the phone (src/utils/syncManifest.test.ts)', () => {
    expect(idsHash(['tx_b', 'inc_1', 'tx_a'])).toBe('0ed0b54e');
    expect(toPaise('2469.9')).toBe(246990n);
    expect(toPaise(null)).toBeNull();
  });

  it('counts rows, sums paise exactly and hashes ids in any order', () => {
    const m = buildManifest(
      [{ id: 'tx_a', amount: 3000 }, { id: 'tx_b', amount: '2469.9' }],
      [{ id: 'inc_1', amount: 2500 }],
    );
    expect(m.transactions).toEqual({ count: 2, paise: '546990', idsHash: idsHash(['tx_b', 'tx_a']) });
    expect(m.incomeRecords).toEqual({ count: 1, paise: '250000', idsHash: idsHash(['inc_1']) });
  });
});
