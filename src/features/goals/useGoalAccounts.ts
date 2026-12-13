// The accounts a goal can keep money in: the bank store's accounts plus the EPFO account, which
// the phone keeps out of the bank store (docs/plans/pf-account.md) so pickers for spending never
// see it. A Retirement goal can hold its money in PF; the usual rule still applies (an account
// never holds more for goals than its balance, the EPFO savings here).

import { useMemo } from 'react';
import { useBankStore, type BankProfileType } from '../../store';
import { usePfStore } from '../pf/pfService';

export function useGoalAccounts(): BankProfileType[] {
  const bankProfiles = useBankStore((s) => s.bankProfiles);
  const pf = usePfStore((s) => s.profile);
  return useMemo(() => (pf ? [...bankProfiles, pf] : bankProfiles), [bankProfiles, pf]);
}
