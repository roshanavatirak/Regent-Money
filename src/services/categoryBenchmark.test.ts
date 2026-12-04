import assert from 'node:assert';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { BENCHMARK, BENCHMARK_ACCOUNTS, type BenchmarkGroup } from './__fixtures__/categoryBenchmark.ts';
import { readSentence } from './voiceParser.ts';
import { withEngineCategory } from '../features/voice/draftCategory.ts';

/*
 * The category engine's release gate (docs/plans/voice-category-engine.md, Phase 4).
 * Every voice sentence in the benchmark runs through the real path: reader, then engine.
 * Known misses live in __fixtures__/category-benchmark-failures.json; a new miss fails the test.
 * To accept today's misses after a deliberate change: UPDATE_CATEGORY_BENCHMARK=1 and run again.
 */

const NOW = Date.UTC(2026, 10, 14, 4, 30);
const SNAPSHOT = new URL('./__fixtures__/category-benchmark-failures.json', import.meta.url);

type Tally = { total: number; right: number; names: number; namesRight: number };
const tally: Partial<Record<BenchmarkGroup, Tally>> = {};
const misses: string[] = [];

for (const c of BENCHMARK) {
  const { draft } = readSentence(c.sentence, BENCHMARK_ACCOUNTS, NOW);
  const d = withEngineCategory(draft, c.sentence, {
    rules: c.rules ?? [],
    customTags: c.customTags ?? [],
    fromAi: false,
    namesAsSaid: false,
  });
  const category = d.categoryBand === 'choose' ? null : d.category;
  const t = (tally[c.group] ??= { total: 0, right: 0, names: 0, namesRight: 0 });
  t.total++;
  if (category === c.category) t.right++;
  else misses.push(`category | ${c.id} | got ${category} | want ${c.category}`);
  if (c.merchant !== undefined) {
    t.names++;
    if (d.merchant === c.merchant) t.namesRight++;
    else misses.push(`name | ${c.id} | got ${d.merchant} | want ${c.merchant}`);
  }
}

const rate = (groups: BenchmarkGroup[], names = false) => {
  let n = 0;
  let ok = 0;
  for (const g of groups) {
    const t = tally[g];
    if (!t) continue;
    n += names ? t.names : t.total;
    ok += names ? t.namesRight : t.right;
  }
  return n ? ok / n : 1;
};
const ALL = Object.keys(tally) as BenchmarkGroup[];
const pct = (x: number) => `${(x * 100).toFixed(2)}%`;

test('the benchmark has at least 1,500 sentences and unique ids', () => {
  assert.ok(BENCHMARK.length >= 1500, `only ${BENCHMARK.length} cases`);
  assert.strictEqual(new Set(BENCHMARK.map((c) => c.id)).size, BENCHMARK.length);
});

test('category: 97% overall', () => {
  assert.ok(rate(ALL) >= 0.97, `overall ${pct(rate(ALL))}`);
});

test('category: every brand, Hindi or misheard, and every saved rule is right', () => {
  for (const g of ['brand', 'brand_hindi', 'brand_misheard', 'saved_rule'] as const) {
    assert.strictEqual(rate([g]), 1, `${g} ${pct(rate([g]))}:\n${misses.filter((m) => m.includes(`| ${g}`)).join('\n')}`);
  }
});

test('merchant name shown: 98%', () => {
  assert.ok(rate(ALL, true) >= 0.98, `names ${pct(rate(ALL, true))}`);
});

test('no new misses since the last accepted run', () => {
  if (process.env.UPDATE_CATEGORY_BENCHMARK === '1') {
    writeFileSync(SNAPSHOT, JSON.stringify(misses.sort(), null, 2) + '\n');
    return;
  }
  const known = new Set<string>(JSON.parse(readFileSync(SNAPSHOT, 'utf8')));
  const fresh = misses.filter((m) => !known.has(m));
  assert.deepStrictEqual(fresh, [], 'new misses (fix them, or accept with UPDATE_CATEGORY_BENCHMARK=1)');
});
