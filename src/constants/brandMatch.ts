// src/constants/brandMatch.ts
//
// Which brand a payment is from, for its logo (see components/MerchantLogo). Pure: no images
// here, so tests can run it. Each brand's logo is assets/brands/<id>.png, listed in
// constants/brandLogos.ts.
//
// Order matters: more specific brands come first, so "Swiggy Instamart" is Instamart, not Swiggy,
// and "Amazon Prime" is Prime, not Amazon.
//
// An alias of 5+ letters also matches inside a word with no spaces ("zomato@hdfcbank",
// "SWIGGYINSTAMART"). A shorter one, or one written "=canva", only matches as a whole word, so "ola"
// never matches "Motorola" and "canva" never matches "canvas".
//
// Payment apps are how it was paid, not who: "Google Pay" or "Amazon Pay" is taken out first, so it
// never shows the Google or Amazon logo.

export const BRANDS: { id: string; aliases: string[] }[] = [
  { id: 'instamart', aliases: ['instamart'] },
  { id: 'toing', aliases: ['toing'] },
  { id: 'district', aliases: ['district by zomato', 'zomato district', 'district app', 'districtapp'] },
  { id: 'flipkartminutes', aliases: ['flipkart minutes', 'flipkartminutes'] },
  { id: 'jiohotstar', aliases: ['jiohotstar', 'hotstar', 'disney plus', 'disneyplus'] },
  { id: 'amazonprime', aliases: ['amazon prime', 'amazonprime', 'prime video', 'primevideo'] },
  { id: 'googleplay', aliases: ['google play', 'googleplay', 'play store', 'playstore'] },
  { id: 'youtube', aliases: ['youtube', 'yt premium'] },
  { id: 'nagpurmetro', aliases: ['nagpur metro', 'nagpurmetro', 'maha metro', 'mahametro'] },
  { id: 'irctc', aliases: ['irctc', 'indian railway', 'indian railways', 'indianrailways'] },
  { id: 'fastag', aliases: ['fastag', 'netc'] },
  { id: 'bookmyshow', aliases: ['bookmyshow', 'book my show'] },
  { id: 'bigbasket', aliases: ['bigbasket', 'big basket', 'bbnow', 'bb now'] },
  { id: 'sonyliv', aliases: ['sonyliv', 'sony liv'] },
  { id: 'zee5', aliases: ['zee5', 'zee 5'] },
  { id: 'zomato', aliases: ['zomato', 'jomato', 'zomoto'] },
  { id: 'swiggy', aliases: ['swiggy', 'bundl technologies', 'bundltechnologies'] },
  { id: 'zepto', aliases: ['zepto', 'kiranakart'] },
  { id: 'flipkart', aliases: ['flipkart'] },
  { id: 'amazon', aliases: ['amazon', 'amzn'] },
  { id: 'uber', aliases: ['uber'] },
  { id: 'ola', aliases: ['ola', 'olacabs', 'ola cabs', 'ani technologies', 'anitechnologies'] },
  { id: 'rapido', aliases: ['rapido', 'roppen'] },
  { id: 'netflix', aliases: ['netflix'] },
  { id: 'spotify', aliases: ['spotify'] },
  { id: 'jio', aliases: ['jio', 'reliance jio', 'reliancejio', 'jio prepaid', 'jio recharge'] },
  { id: 'airtel', aliases: ['airtel', 'bharti airtel', 'bhartiairtel'] },
  { id: 'vi', aliases: ['vodafone', 'vodafone idea', 'vodafoneidea', 'vi recharge', 'vi prepaid', 'vi postpaid'] },
  { id: 'chatgpt', aliases: ['chatgpt', 'openai'] },
  { id: 'claude', aliases: ['anthropic', 'claude pro', 'claude max', 'claude ai', 'claude.ai', 'claudeai'] },
  { id: 'canva', aliases: ['=canva'] },
  { id: 'linkedin', aliases: ['linkedin', 'linked in'] },
  { id: 'microsoft', aliases: ['microsoft', 'msft', 'xbox', 'office 365', 'office365'] },
  { id: 'google', aliases: ['=google'] },
];

const words = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

const PAYMENT_APPS = /google\s*pay|gpay|amazon\s*pay|phone\s*pe|paytm|bhim|cred\s*pay/gi;

const PREPARED = BRANDS.map((b) => ({
  id: b.id,
  aliases: b.aliases.map((a) => {
    const wordOnly = a.startsWith('=');
    const name = wordOnly ? a.slice(1) : a;
    return { spaced: words(name), flat: wordOnly ? '' : squash(name) };
  }),
}));

const cache = new Map<string, string | null>();

/** The brand id for a payment's names (merchant, payee, UPI ID), or null when it isn't a known brand. */
export function matchBrand(...texts: (string | null | undefined)[]): string | null {
  const joined = texts.filter((t): t is string => !!t && typeof t === 'string').join(' | ');
  if (!joined) return null;
  const hit = cache.get(joined);
  if (hit !== undefined) return hit;
  const text = joined.replace(PAYMENT_APPS, ' ');
  const spaced = words(text);
  const flat = squash(text);
  let found: string | null = null;
  for (const b of PREPARED) {
    if (b.aliases.some((a) => spaced.includes(a.spaced) || (a.flat.length >= 5 && flat.includes(a.flat)))) {
      found = b.id;
      break;
    }
  }
  if (cache.size > 2000) cache.clear();
  cache.set(joined, found);
  return found;
}
