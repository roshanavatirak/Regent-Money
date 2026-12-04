// The user's saved answers per SMS template (Settings → Saved answers), from the server.

import { apiFetch } from '../../services/apiClient';
import type { TemplateAnswer } from './autoFixModel';

export interface SavedAnswer {
  templateKey: string;
  answer: TemplateAnswer;
  updatedAt: number;
  label: string | null;
}

export async function fetchSavedAnswers(): Promise<SavedAnswer[]> {
  const res = await apiFetch('/sync/sms-template-rules');
  if (!res.ok) throw new Error('Could not load your saved answers.');
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

/** The answers as a lookup; empty when they can't be loaded (nothing is then fixed by rule). */
export async function savedAnswerMap(): Promise<Map<string, TemplateAnswer>> {
  try {
    return new Map((await fetchSavedAnswers()).map((a) => [a.templateKey, a.answer]));
  } catch {
    return new Map();
  }
}
