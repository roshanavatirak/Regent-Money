#!/usr/bin/env node
/**
 * Phase 0 helper: turns pulled notification captures into a deduplicated sample set
 * ready for labelling.
 *
 *   node scripts/notif-capture-summary.js notif-samples/raw [notif-samples/samples.json]
 *
 * Reads every capture-*.jsonl under the input folder (recursively, so captures from several
 * phones can sit in sub-folders), drops "removed" events, ongoing/progress and group-summary
 * notifications, collapses identical texts per app, and writes:
 *   - samples.json : one entry per unique (pkg, title, text) with an empty "label" to fill in
 *   - a per-app count table on stdout
 *
 * Output still contains real names and amounts. Keep it in notif-samples/ (gitignored) and
 * anonymise by hand before copying any case into src/services/__fixtures__/.
 */
const fs = require('fs');
const path = require('path');

const inDir = process.argv[2] || 'notif-samples/raw';
const outFile = process.argv[3] || path.join(path.dirname(inDir), 'samples.json');

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return walk(p);
    return /^capture-.*\.jsonl$/.test(e.name) ? [p] : [];
  });
}

const files = walk(inDir);
if (files.length === 0) {
  console.error(`No capture-*.jsonl files found under ${inDir}`);
  process.exit(1);
}

const pickText = (f) => f.bigText || f.text || (Array.isArray(f.textLines) ? f.textLines.join('\n') : '') || f.ticker || '';

const unique = new Map();
const perApp = {};
let total = 0;
let bad = 0;

for (const file of files) {
  for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!raw.trim()) continue;
    let rec;
    try {
      rec = JSON.parse(raw);
    } catch {
      bad++;
      continue;
    }
    if (rec.event === 'removed' || rec.ongoing || rec.groupSummary) continue;
    total++;
    const f = rec.fields || {};
    const title = f.title || f['title.big'] || '';
    const text = pickText(f);
    if (!title && !text) continue;

    const app = (perApp[rec.pkg] ||= { captured: 0, unique: 0 });
    app.captured++;

    const key = `${rec.pkg}\u0000${title}\u0000${text}`;
    const existing = unique.get(key);
    if (existing) {
      existing.seen++;
      continue;
    }
    app.unique++;
    unique.set(key, {
      pkg: rec.pkg,
      title,
      text,
      subText: f.subText || undefined,
      channelId: rec.channelId || undefined,
      category: rec.category || undefined,
      device: rec.device,
      sdk: rec.sdk,
      postTime: rec.postTime,
      seen: 1,
      // Fill in by hand: kind = debit | credit | refund | failed | promo | reminder | other
      label: { kind: null, amount: null, counterparty: null, referenceId: null, accountSuffix: null },
    });
  }
}

const samples = [...unique.values()].sort((a, b) => a.pkg.localeCompare(b.pkg) || a.postTime - b.postTime);
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify({ generatedAt: new Date().toISOString(), samples }, null, 2));

console.log(`Read ${files.length} file(s), ${total} notifications${bad ? `, ${bad} unreadable line(s)` : ''}.`);
console.table(
  Object.entries(perApp)
    .sort((a, b) => b[1].captured - a[1].captured)
    .map(([pkg, v]) => ({ pkg, ...v })),
);
console.log(`Wrote ${samples.length} unique samples to ${outFile}`);
