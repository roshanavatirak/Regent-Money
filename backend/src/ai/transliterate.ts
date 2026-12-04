/**
 * Hindi (Devanagari) words written in English letters, and "sound keys" that let spellings that
 * sound alike match ("swiggy", "swiggi", "sviggy" -> "svigi").
 *
 * Two identical copies: src/services/transliterate.ts (app) and backend/src/ai/transliterate.ts
 * (server). Edit the app copy, then run `node scripts/sync-voice-parser.mjs`.
 *
 * Plain character ranges only, no Unicode classes or String.normalize: older phones' JavaScript
 * engines may not support them.
 */

const VOWELS: Record<string, string> = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai',
  'ओ': 'o', 'औ': 'au', 'ऑ': 'o', 'ऍ': 'e', 'ऎ': 'e', 'ऒ': 'o',
};

const SIGNS: Record<string, string> = {
  'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o',
  'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e', 'ॆ': 'e', 'ॊ': 'o',
};

const CONSONANTS: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh',
  'ञ': 'n', 'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd',
  'ध': 'dh', 'न': 'n', 'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r',
  'ल': 'l', 'ळ': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
};

/** The same letters with a nukta dot, as one character (U+0958-U+095F) or two (letter + U+093C). */
const NUKTA_SOUNDS: Record<string, string> = {
  'क': 'q', 'ख': 'kh', 'ग': 'g', 'ज': 'z', 'ड': 'r', 'ढ': 'rh', 'फ': 'f', 'य': 'y',
};
const NUKTA_PRECOMPOSED = 'कखगजडढफय';

const VIRAMA = '्';
const NUKTA = '़';
const ANUSVARA = 'ं';
const CHANDRABINDU = 'ँ';
const VISARGA = 'ः';

/**
 * English words people say in Hindi script, written the usual English way: "स्टोर" is "store",
 * not "stor". Used for names of local shops and everyday words.
 */
export const HINDI_WORDS: Record<string, string> = {
  'स्टोर': 'store', 'स्टोर्स': 'stores', 'जनरल': 'general', 'मेडिकल': 'medical', 'मेडिकल्स': 'medicals',
  'किराना': 'kirana', 'शॉप': 'shop', 'दुकान': 'dukan', 'रेस्टोरेंट': 'restaurant', 'रेस्टोरेन्ट': 'restaurant',
  'होटल': 'hotel', 'सुपरमार्केट': 'supermarket', 'मार्ट': 'mart', 'बेकरी': 'bakery', 'स्वीट्स': 'sweets',
  'स्वीट': 'sweet', 'एंड': 'and', 'ब्रदर्स': 'brothers', 'सन्स': 'sons', 'संस': 'sons', 'फार्मेसी': 'pharmacy',
  'केमिस्ट': 'chemist', 'क्लिनिक': 'clinic', 'हॉस्पिटल': 'hospital', 'जिम': 'gym', 'सैलून': 'salon',
  'पार्लर': 'parlour', 'पेट्रोल': 'petrol', 'पंप': 'pump', 'टी': 'tea', 'स्टॉल': 'stall', 'सेंटर': 'centre',
  'सेन्टर': 'centre', 'मोबाइल': 'mobile', 'इलेक्ट्रॉनिक्स': 'electronics', 'ट्रेडर्स': 'traders',
  'एंटरप्राइजेज': 'enterprises', 'एंटरप्राइज': 'enterprise', 'फूड्स': 'foods', 'फूड': 'food', 'कैफे': 'cafe',
  'कॉफी': 'coffee', 'डेयरी': 'dairy', 'डेरी': 'dairy', 'फ्रेश': 'fresh', 'बाजार': 'bazaar', 'मार्केट': 'market',
  'ऑटो': 'auto', 'टैक्सी': 'taxi', 'बस': 'bus', 'मेट्रो': 'metro', 'ट्रेन': 'train', 'टिकट': 'ticket',
  'रिचार्ज': 'recharge', 'बिल': 'bill', 'लाइट': 'light', 'गैस': 'gas', 'सिलेंडर': 'cylinder',
  'मम्मी': 'mummy', 'मम्मा': 'mumma', 'पापा': 'papa', 'भैया': 'bhaiya', 'भाई': 'bhai', 'दीदी': 'didi',
  'बहन': 'behen', 'चाचा': 'chacha', 'चाची': 'chachi', 'मामा': 'mama', 'मामी': 'mami', 'नाना': 'nana',
  'नानी': 'nani', 'दादा': 'dada', 'दादी': 'dadi', 'बेटा': 'beta', 'बेटी': 'beti', 'पति': 'pati',
  'पत्नी': 'patni', 'जी': 'ji', 'चाय': 'chai', 'नाश्ता': 'nashta', 'खाना': 'khana', 'साहब': 'sahab', 'भाभी': 'bhabhi',
};

interface Syllable {
  consonants: string;
  /** The vowel written, '' after a virama, or null for the inherent "a". */
  vowel: string | null;
  /** Anusvara, chandrabindu or visarga after it. */
  tail: string;
}

const isConsonant = (c: string) => c in CONSONANTS || (c >= '\u0958' && c <= '\u095F');

/** One Devanagari word in English letters, before readability tidying. */
const romanizeWord = (word: string): string => {
  const syllables: Syllable[] = [];
  let pendingConsonants = '';
  const chars = word.split('');
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (isConsonant(c)) {
      let sound: string;
      if (c >= '\u0958' && c <= '\u095F') sound = NUKTA_SOUNDS[NUKTA_PRECOMPOSED[c.charCodeAt(0) - 0x0958]];
      else if (chars[i + 1] === NUKTA) {
        sound = NUKTA_SOUNDS[c] ?? CONSONANTS[c];
        i++;
      } else sound = CONSONANTS[c];
      const next = chars[i + 1];
      if (next === VIRAMA) {
        pendingConsonants += sound;
        i++;
        if (i === chars.length - 1) syllables.push({ consonants: pendingConsonants, vowel: '', tail: '' });
        continue;
      }
      if (next && next in SIGNS) {
        syllables.push({ consonants: pendingConsonants + sound, vowel: SIGNS[next], tail: '' });
        i++;
      } else {
        syllables.push({ consonants: pendingConsonants + sound, vowel: null, tail: '' });
      }
      pendingConsonants = '';
    } else if (c in VOWELS) {
      syllables.push({ consonants: pendingConsonants, vowel: VOWELS[c], tail: '' });
      pendingConsonants = '';
    } else if (c === ANUSVARA || c === CHANDRABINDU || c === VISARGA) {
      if (syllables.length) syllables[syllables.length - 1].tail += c === VISARGA ? 'h' : 'N';
    } else if (c >= '\u0966' && c <= '\u096F') {
      syllables.push({ consonants: String(c.charCodeAt(0) - 0x0966), vowel: '', tail: '' });
    }
  }

  // Hindi drops the written "a" at the end of a word (कमल -> kamal) and between a vowel and a
  // consonant + vowel (कमला -> kamla). Words of one letter keep it.
  const sounds = syllables.map((s) => (s.vowel === null ? 'a' : s.vowel));
  const last = syllables.length - 1;
  if (last > 0 && syllables[last].vowel === null && !syllables[last].tail) sounds[last] = '';
  for (let i = last - 1; i >= 1; i--) {
    if (syllables[i].vowel !== null || syllables[i].tail) continue;
    const before = sounds[i - 1] !== '';
    const after = sounds[i + 1] !== '' && syllables[i + 1].consonants !== '';
    if (before && after && syllables[i].consonants.length > 0) sounds[i] = '';
  }

  let out = '';
  for (let i = 0; i < syllables.length; i++) {
    const s = syllables[i];
    out += s.consonants + sounds[i];
    if (s.tail) {
      const nextStart = syllables[i + 1]?.consonants[0] ?? '';
      out += s.tail.replace(/N/g, /^[pbm]/.test(nextStart) ? 'm' : 'n');
    }
  }
  return out;
};

/** Makes a romanised word read like the usual English spelling: राहुल -> rahul, मम्मी -> mammi. */
const tidy = (w: string): string =>
  w
    .replace(/aa/g, 'a')
    .replace(/ee$/, 'i')
    .replace(/oo$/, 'u')
    // व after another consonant sounds like w: स्विग्गी -> swiggi, द्वारका -> dwarka
    .replace(/([bcdfghjklmnpqrstxz])v/g, '$1w');

const DEVANAGARI_RUN = /[\u0900-\u0963\u0966-\u097F]+/g;

/** True when the text has any Hindi (Devanagari) letters. */
export const hasDevanagari = (text: string): boolean => /[\u0900-\u097F]/.test(text);

/**
 * Text with every Hindi word written in English letters; other words are left alone.
 * "शर्मा जनरल स्टोर" -> "sharma general store".
 */
export const transliterate = (text: string): string =>
  String(text || '').replace(DEVANAGARI_RUN, (run) => {
    const plain = run.replace(/[\u0958-\u095F]/g, (c) => NUKTA_PRECOMPOSED[c.charCodeAt(0) - 0x0958]).replace(/\u093C/g, '');
    return HINDI_WORDS[plain] ?? tidy(romanizeWord(run));
  });

/**
 * A simplified sound of a word, so spellings that sound alike are equal:
 * swiggy / swiggi / sviggy -> "svigi", zomato / jomato -> "jomato", pharmeasy / farmeasy -> "farmesi".
 */
export const soundKey = (word: string): string =>
  transliterate(String(word || ''))
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/c(?!h)/g, 'k')
    .replace(/q/g, 'k')
    .replace(/w/g, 'v')
    .replace(/z/g, 'j')
    .replace(/x/g, 'ks')
    .replace(/ee|ea|ie/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/y/g, 'i')
    .replace(/(.)\1+/g, '$1');

/** Levenshtein distance, stopping early once it is over `max`. */
export const editDistance = (a: string, b: string, max = 2): number => {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
};
