// Copies the phone's voice reader and category engine to the server, changing only import paths.
// Run after editing any of the files below:
//   node scripts/sync-voice-parser.mjs
// src/services/voiceParser.test.ts fails if a server copy differs.
import { readFileSync, writeFileSync } from 'node:fs';

/** App file -> server file, and the import paths that differ between them. */
const SERVER_COPIES = [
  ['src/services/voiceParser.ts', 'backend/src/ai/voice-parser.ts'],
  ['src/services/bankMatch.ts', 'backend/src/ai/bank-match.ts'],
  ['src/services/categoryEngine.ts', 'backend/src/ai/category-engine.ts'],
  ['src/services/merchantDictionary.ts', 'backend/src/ai/merchant-dictionary.ts'],
  ['src/services/transliterate.ts', 'backend/src/ai/transliterate.ts'],
];

const IMPORTS = [
  ["from '../constants/merchantTagRules';", "from '../sync/merchant-tag-rules';"],
  ["from './bankMatch';", "from './bank-match';"],
  ["from './merchantDictionary';", "from './merchant-dictionary';"],
];

const toServer = (text) => IMPORTS.reduce((t, [app, server]) => t.split(app).join(server), text);

for (const [app, server] of SERVER_COPIES) writeFileSync(server, toServer(readFileSync(app, 'utf8')));
console.log('Voice reader and category engine copied to the server.');
