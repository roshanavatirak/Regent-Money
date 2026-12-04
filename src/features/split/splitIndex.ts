// The split index for the spending totals: paise friends owe back, per payment id.
// Read from the Borrow & Lend store at call time (required lazily, so utils that use it don't
// pull the store in at import, and plain-Node tests without the store still work). Rebuilt
// only when the ledger's entries change.

import { splitOwedIndex } from './splitModel';

let lastEntries: unknown = null;
let lastIndex: Map<string, number> = new Map();

export function currentSplitIndex(): Map<string, number> {
  let entries: any[] | undefined;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    entries = require('../../store/peerStore').usePeerStore.getState().entries;
  } catch {
    return lastIndex;
  }
  if (!Array.isArray(entries)) return lastIndex;
  if (entries !== lastEntries) {
    lastEntries = entries;
    lastIndex = splitOwedIndex(entries);
  }
  return lastIndex;
}
