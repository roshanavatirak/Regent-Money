// Global scan: screenshots, a statement or a diary page with no account picked first.
// The server reads them and says which account each row belongs to (POST /sync/upload-global);
// the user checks them on GlobalReviewModal, then they are saved (POST /sync/ocr-sync-global).

import { authService } from '../../services/authService';
import { getBackendUrl } from '../../config/api';
import { uploadFiles, UploadError } from '../../services/uploadFile';
import type { DuplicateLevel } from '../../utils/duplicateMatch';

const BACKEND_URL = getBackendUrl();

export type GlobalScanKind = 'screenshot' | 'statement' | 'diary';
export const MAX_SCAN_FILES = 5;

export interface ScanMatch {
  bankProfileId: string | null;
  confidence: 'high' | 'medium' | 'none';
  reasonCode: string;
  reason: string;
}

export interface ScanTransfer {
  groupKey: string;
  kind: 'self' | 'atm';
  direction: 'out' | 'in';
  otherAccountId: string | null;
  otherRowKey: string | null;
  existingOther: { id: string; kind: 'debit' | 'credit' } | null;
  createOther: boolean;
  evidence: string[];
}

export interface ScanRowResult {
  key: string;
  fileIndex: number;
  type: 'debit' | 'credit';
  amount: number;
  date: string;
  time: string | null;
  merchant: string;
  category: string;
  referenceId: string | null;
  balanceAfter: number | null;
  paymentMode: string;
  uncertain: string[];
  match: ScanMatch;
  /** Already saved ('certain') or maybe ('possible'). Servers before 17 Dec 2026 send only id and kind. */
  duplicateOf: {
    id: string;
    kind: 'debit' | 'credit';
    level?: DuplicateLevel;
    name?: string;
    amount?: number;
    timestamp?: number;
    bankProfileId?: string | null;
    transfer?: boolean;
  } | null;
  transfer: ScanTransfer | null;
}

export interface ScanFileResult {
  fileIndex: number;
  ok: boolean;
  sourceType: string | null;
  error: string | null;
}

export interface GlobalScanResult {
  files: ScanFileResult[];
  rows: ScanRowResult[];
}

export interface PickedFile {
  uri: string;
  name?: string;
  mimeType?: string | null;
  webFile?: Blob;
}

const token = () => {
  const t = authService.getAccessToken();
  if (!t) throw new UploadError('Sign in again to scan.', 401);
  return t;
};

export async function scanGlobal(kind: GlobalScanKind, files: PickedFile[], password?: string): Promise<GlobalScanResult> {
  const json = await uploadFiles({
    url: `${BACKEND_URL}/sync/upload-global`,
    files: files.map((f, i) => ({
      uri: f.uri,
      name: f.name || (kind === 'statement' ? `statement-${i + 1}.pdf` : `scan-${i + 1}.jpg`),
      webFile: f.webFile,
    })),
    fields: { kind, password: password || undefined },
    headers: { Authorization: `Bearer ${token()}` },
    maxBytes: 25 * 1024 * 1024,
    // Files are read in parallel on the server; a statement can take up to two minutes
    timeoutMs: kind === 'statement' ? 120_000 : 75_000,
  });
  return { files: json.files || [], rows: json.rows || [] };
}

export interface GlobalSavePayload {
  applyBalanceChange: boolean;
  rows: {
    bankProfileId: string;
    amount: number;
    type: 'debit' | 'credit';
    date: string;
    time?: string | null;
    timestamp?: number;
    merchant: string;
    category?: string;
    referenceId?: string;
    balanceAfter?: number | null;
    /** Marked as already added and ticked anyway. Sent only then. */
    addAnyway?: boolean;
  }[];
  transfers: {
    fromBankProfileId?: string;
    toBankProfileId?: string;
    amount: number;
    date: string;
    time?: string | null;
    timestamp?: number;
    referenceId?: string;
    existingDebitId?: string;
    existingCreditId?: string;
    addAnyway?: boolean;
  }[];
  rememberRules: { merchant: string; bankProfileId: string }[];
}

export interface GlobalSaveResult {
  success: boolean;
  accounts: { bankProfileId: string; addedTransactionsCount: number; addedIncomeCount: number; updatedBalance: number | null }[];
  addedTransactionsCount: number;
  addedIncomeCount: number;
  transfers: number;
  linkedExisting: number;
}

export async function saveGlobal(payload: GlobalSavePayload, importedFrom: 'image' | 'statement'): Promise<GlobalSaveResult> {
  const res = await fetch(`${BACKEND_URL}/sync/ocr-sync-global?from=${importedFrom}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const raw = json.message || json.error;
    throw new Error(Array.isArray(raw) ? raw.join('\n') : typeof raw === 'string' ? raw : 'Couldn’t import these transactions.');
  }
  return json;
}
