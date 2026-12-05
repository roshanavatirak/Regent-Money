// src/services/privacyRightsService.ts
//
// The person's data rights under the DPDP Act 2023: a summary of their data, requests
// (correct, erase, complain…) and a nominee. Backend: backend/src/privacy.

import { apiFetch } from './apiClient';

export type RightsKind = 'summary' | 'correction' | 'erasure' | 'nominee' | 'grievance' | 'withdraw_consent' | 'other';
export type RequestStatus = 'open' | 'in_progress' | 'done' | 'rejected';

export interface DataSummary {
  generatedAt: number;
  account: {
    name: string | null;
    email: string | null;
    phone: string | null;
    signInMethod: string;
    createdAt: number | null;
    profile: { label: string; held: boolean }[];
  };
  records: { key: string; label: string; count: number | null }[];
  onPhoneOnly: string[];
  consent: {
    termsVersion: string | null;
    privacyVersion: string | null;
    ageConfirmedAt: number | null;
    history: { action: 'accept' | 'withdraw'; termsVersion: string | null; privacyVersion: string | null; source: string; at: number }[];
  };
  nominee: { set: boolean; relation: string | null };
  openRequests: number;
  processors: { name: string; purpose: string }[];
  retention: string[];
}

export interface RightsRequest {
  id: string;
  kind: RightsKind;
  kindLabel: string;
  details: string | null;
  status: RequestStatus;
  response: string | null;
  createdAt: number;
  dueAt: number;
  resolvedAt: number | null;
}

export interface Nominee {
  name: string;
  contact: string;
  relation: string | null;
  updatedAt: number;
}

async function json<T>(res: Response, fallback: string): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = Array.isArray(data?.message) ? data.message[0] : data?.message;
    throw new Error(typeof msg === 'string' && msg ? msg : fallback);
  }
  return data as T;
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export const privacyRightsService = {
  async summary(): Promise<DataSummary> {
    return json(await apiFetch('/privacy/summary'), 'Couldn’t load your data summary.');
  },

  async requests(): Promise<RightsRequest[]> {
    return json(await apiFetch('/privacy/requests'), 'Couldn’t load your requests.');
  },

  async createRequest(kind: RightsKind, details: string): Promise<RightsRequest> {
    const res = await apiFetch('/privacy/requests', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ kind, details }) });
    return json(res, 'Couldn’t send your request. Check your connection and try again.');
  },

  async nominee(): Promise<Nominee | null> {
    const data = await json<{ nominee: Nominee | null }>(await apiFetch('/privacy/nominee'), 'Couldn’t load your nominee.');
    return data.nominee ?? null;
  },

  async setNominee(input: { name: string; contact: string; relation: string }): Promise<Nominee> {
    const res = await apiFetch('/privacy/nominee', { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(input) });
    return json(res, 'Couldn’t save your nominee. Try again.');
  },

  async removeNominee(): Promise<void> {
    await json(await apiFetch('/privacy/nominee', { method: 'DELETE' }), 'Couldn’t remove your nominee. Try again.');
  },
};
