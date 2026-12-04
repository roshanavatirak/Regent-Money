// Every sentence in voiceCorpus.json (built by scripts/build-voice-corpus.py) must read the way
// a person would fill it in by hand. The server runs the same set: backend/src/ai/voice-corpus.spec.ts
import assert from 'node:assert';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { readSpokenLocally } from './voiceLocalRead.ts';

const corpus = JSON.parse(readFileSync(new URL('./voiceCorpus.json', import.meta.url), 'utf8')) as {
  accounts: string[];
  cases: { text: string; expect: Record<string, unknown> }[];
};
const NOW = Date.UTC(2026, 11, 4, 6, 0);
const YESTERDAY = '2026-12-03';

test(`the voice reader gets all ${corpus.cases.length} sample sentences right`, () => {
  const wrong: string[] = [];
  for (const { text, expect } of corpus.cases) {
    const r = readSpokenLocally(text, corpus.accounts, NOW);
    for (const [field, want] of Object.entries(expect)) {
      const got = field === 'onPhone' ? r.confident : (r.draft as any)[field];
      const expected = field === 'date' && want === 'yesterday' ? YESTERDAY : want;
      if (got !== expected) wrong.push(`"${text}": ${field} is ${JSON.stringify(got)}, should be ${JSON.stringify(expected)}`);
    }
  }
  assert.deepStrictEqual(wrong, []);
});
