// Copies the phone's voice reader to the server, changing only its two import paths.
// Run after editing src/services/voiceParser.ts or src/services/bankMatch.ts:
//   node scripts/sync-voice-parser.mjs
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';

const phone = readFileSync('src/services/voiceParser.ts', 'utf8');
const server = phone
  .replace("from '../constants/merchantTagRules';", "from '../sync/merchant-tag-rules';")
  .replace("from './bankMatch';", "from './bank-match';");
writeFileSync('backend/src/ai/voice-parser.ts', server);
copyFileSync('src/services/bankMatch.ts', 'backend/src/ai/bank-match.ts');
console.log('Voice reader copied to the server.');
