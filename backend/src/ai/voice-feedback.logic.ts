// The voice corrections the app may send: five fields, each yes or no. Pure, for tests.

export const VOICE_FIELDS = ['amount', 'account', 'note', 'category', 'type'] as const;
export type VoiceField = (typeof VOICE_FIELDS)[number];

/** Only the known fields, as true/false. Anything else in the body is ignored. */
export const cleanCorrections = (raw: unknown): Record<VoiceField, boolean> | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const out = {} as Record<VoiceField, boolean>;
  for (const f of VOICE_FIELDS) out[f] = r[f] === true;
  return out;
};

