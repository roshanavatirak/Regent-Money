// The same sample sentences the phone tests (src/services/voiceCorpus.json), read by the
// server's copy of the voice reader.
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseSpokenTransaction } from './voice-parser';

const corpus = JSON.parse(readFileSync(join(__dirname, '../../../src/services/voiceCorpus.json'), 'utf8')) as {
  accounts: string[];
  cases: { text: string; expect: Record<string, unknown> }[];
};
const NOW = Date.UTC(2026, 11, 4, 6, 0);

describe('voice reader sample sentences', () => {
  it(`reads all ${corpus.cases.length} the way a person would`, () => {
    const wrong: string[] = [];
    for (const { text, expect } of corpus.cases) {
      const d: any = parseSpokenTransaction(text, corpus.accounts, NOW);
      for (const [field, want] of Object.entries(expect)) {
        if (field === 'onPhone') continue; // the phone's decision; the server always asks the AI
        const expected = field === 'date' && want === 'yesterday' ? '2026-12-03' : want;
        if (d[field] !== expected) wrong.push(`"${text}": ${field} is ${JSON.stringify(d[field])}, should be ${JSON.stringify(expected)}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
