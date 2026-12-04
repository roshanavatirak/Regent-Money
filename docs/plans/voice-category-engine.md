# Voice category engine: the right merchant name and category, every time

Status: all phases (0 to 5) built (2026-12-05). Voice entry uses the engine (`src/services/categoryEngine.ts`, `src/features/voice/draftCategory.ts`); corrections become synced rules and names (`merchantAliasService.ts`, `categoryHistory.ts`). Phase 4: 1,505-sentence benchmark gated in `src/services/categoryBenchmark.test.ts` (97% overall, 100% brands and saved rules, 98% names, no new misses against `__fixtures__/category-benchmark-failures.json`); each saved voice entry reports its category source and band, and Admin > AI services shows the fix rate per source, red above 5%. Phase 5: SMS tagging (app and server), statement and screenshot scans, and manual entry use `categoryForTransaction` in the engine: saved rule, then what the message says, then the brand dictionary, own tags and clear words, then the shared rules. Manual entry suggests a category from the note until one is picked by hand. CRED is a known name with no category guess (it pays rent, fees and card bills alike).

## Goal

When someone says a payment ("स्विग्गी पर ₹400 एचडीएफसी से", "kal petrol 500", "Rahul ko 2000 bheje"):

- the merchant shows in English ("Swiggy"), whatever language it was said in;
- the category is right (Food), or the app says plainly that it isn't sure and offers the likely ones;
- anything the person taught the app ("Always tag Swiggy as Food", a category they changed before) is used every time;
- nothing the person corrects is ever got wrong again.

**No classifier is right 100% of the time, and a plan that claims to be will fail quietly.** What we can guarantee instead:

1. **100% on what the person taught.** A saved rule always wins, offline too. A test enforces this.
2. **100% on known brands.** Every brand in the dictionary, in English, Hindi or common misspellings, lands in its category. Benchmark cases enforce this.
3. **Never silently wrong.** Each guess carries a confidence. A low one is shown as "Check category" with the best options, never as a quiet Misc or a confident-looking wrong pick.
4. **97%+ on everything else**, measured on a 1,500-sentence benchmark, with no release allowed to lower it.

## How it works today, and what's wrong

| Piece | Where | Problem |
|---|---|---|
| Merchant name cleaning | `normalizeMerchantName` in `src/constants/transactionTags.ts` | `replace(/[^\w\s]/g, ' ')` deletes every non-English letter. "स्विग्गी" becomes "". So brand rules and saved "Always tag" rules **never** match a Hindi name. That's why your test came out as "स्विग्गी", Misc. |
| Brand list | `KNOWN_MERCHANTS` in `voiceParser.ts` | About 60 brands, English spellings only. No "स्विग्गी", "जोमैटो", "पेट्रोल", and no misheard spellings ("swigy", "zomoto"). |
| Category words | `CATEGORY_WORDS` in `voiceParser.ts` | A good start (khana, chai, petrol…) but small, and it can overlap with brands ("chai" is in both). |
| Shared rules | `predictTag` in `merchantTagRules.ts` (app and server copies) | Built for SMS merchant text. Gets nothing from a Hindi name (see the first row). |
| Saved rules | `tagLearningService` (`user_merchant_tags_map`, synced through `/sync/merchant-tag-rule`) | Loose matching: any saved name *contained in* another counts. A short key can hit an unrelated merchant. Keys are cleaned the same broken way, so Hindi names can't be saved. |
| Voice notes | `voiceLearning.ts` (`voice_learned_notes_v1`) | Remembers "I renamed X to Y" on this phone only. Not synced, not used to pick a category. |
| Server AI | `voice.service.ts` prompt | Gets the sentence and the accounts, but not the person's saved rules or custom tags. It can only pick built-in categories, so a custom tag like "Gym" is never chosen. |
| Fallback when the AI is unavailable | `understandSpokenText` | Uses the phone's reading only. A Hindi merchant stays in Hindi and lands in Misc. |
| Feedback | `core.voice_feedback` | Counts *that* a field was corrected, not which category it became or what made the wrong guess. We can't see where mistakes come from. |

## The engine

One pure module, `categoryEngine.ts`, kept in two identical copies (phone and server) the same way as `voiceParser.ts`, with a test that fails if they differ. It does no network calls and no AI; it is synchronous and works offline. The AI is an optional extra on top, never something the engine depends on.

```
sentence ─▶ 1 Normalise ─▶ 2 Find the merchant ─▶ 3 Score categories ─▶ 4 Decide ─▶ review screen
              (script,         (brand dictionary,     (ordered sources,      (confidence      │
               spelling)        aliases, person)       each with a score)     bands)          ▼
                                                                                         5 Learn from
                                                                                           what's saved
```

### 1. Normalise (works for any script)

- Unicode NFC, lower case, Devanagari digits to 0–9, ₹/rs/rupaye unified.
- Use a Unicode-aware cleaner (`/[^\p{L}\p{N}\s]/gu`), so Hindi letters survive. Fix `normalizeMerchantName` the same way.
- **Transliterate Devanagari to English** with a rule table tuned for Indian names and brands: स्विग्गी → swiggi, पेट्रोल → petrol, शर्मा → sharma.
- Keep three forms of every word:
  - the original, for "You said";
  - the transliterated form, used for matching;
  - a **sound key** (a simplified phonetic code: drop doubled letters, merge v/w, ph/f, z/j, ee/i), so "swiggi", "swiggy" and "sviggy" all give the same key.

### 2. Find the merchant

A **brand dictionary** (`merchantDictionary.ts`, shared): about 500 Indian brands at first. Each entry has:
- an English display name ("Swiggy");
- its category;
- aliases in English, Devanagari and common speech-to-text mishearings ("swiggy", "swigy", "स्विग्गी", "स्विगी").

Matching, in order:
1. An exact alias.
2. The same sound key.
3. Edit distance 1 for words of 5 or more letters.

Short words (4 letters or fewer, like "ola", "vi", "jio") match exactly only, so "ola" never matches "coca cola" or the Hindi word "ओला" (hail).

Not a brand:
- **A person** ("Rahul ko", "मम्मी को", or a name before ko/ne/se/ke) → money transfer.
- **A local shop** ("शर्मा जनरल स्टोर") → transliterated into title case: "Sharma General Store".

The display name is always English. The spoken form stays visible in "You said". A setting, **Settings → Voice → Show names as said**, keeps the original script for anyone who prefers it.

### 3. Score the categories

Every source gives zero or more `{category, score, reason}`. They are listed strongest first:

| # | Source | Score | Example reason shown to the user |
|---|---|---|---|
| 1 | **Your saved rule** for this merchant ("Always tag"), exact merchant key | 1.00 | "You always tag Swiggy as Food" |
| 2 | **Your past corrections**: you changed this merchant's category before (counts kept per merchant) | 0.97 | "You picked Food for Swiggy last time" |
| 3 | **A category word said** for this payment ("dawai", "petrol", "kiraya", "khana") | 0.93 | "You said दवाई" |
| 4 | **Brand dictionary** | 0.92 | "Swiggy is Food" |
| 5 | **Shared merchant rules** (`predictTag`), on the transliterated name | 0.85 | "Swiggy is Food" |
| 6 | **The AI's pick** (server, optional): must come with the word it was based on, and that word must appear in the sentence | 0.70 | (none) |
| 7 | **Person detected** → money transfer (debit) / money received (credit) | 0.80 | "Looks like a person" |
| 8 | **Direction default**: credit with a refund/cashback word → refund; salary words → salary | 0.80 | (none) |

**Your saved rule against what you said this time:** "Amazon pe dawai 300" when you always tag Amazon as Shopping. The rule says "always", so it wins (source 1), and the review shows the spoken word as a one-tap alternative: "You said दवाई: Medical?". Decision 1 below confirms this order.

**Agreement:** when two independent sources pick the same category (brand dictionary + category word), the score rises to at least 0.95.

### 4. Decide and show

| Top score | What the review screen shows |
|---|---|
| ≥ 0.90 | Category set. A one-line reason under it ("You always tag Swiggy as Food"). |
| 0.60–0.90 | Category set, plus a small amber "Check category" and the next two options as chips. |
| < 0.60 | No guess. Amber "Choose a category" with the three likeliest options; Misc only if the person picks it. |

A custom tag the person made ("Gym") is a valid answer from sources 1, 2 and 6.

### 5. Learn from every save

When a voice entry is saved:
- **Category changed by the person:** save a rule `merchantKey → category`. It is on by default; the existing "Always tag" toggle switches it off. It syncs through `/sync/merchant-tag-rule`, so every device and the SMS path use it too.
- **Merchant renamed:** save the spoken form as an alias of the chosen name (स्विग्गी → Swiggy), synced as well. This replaces the phone-only `voice_learned_notes_v1`, which is moved over once.
- **Category kept:** the per-merchant count goes up (source 2 grows more certain).
- Rule keys use the new Unicode-safe normalisation. Old keys are English already, so existing rules still match; a one-time step re-keys them anyway, and it is idempotent.

**Matching saved rules:**
1. Exact key first.
2. Then the same sound key.
3. Then "every word of the saved name is in this name" for names of 2 or more words.

Never "any substring": that's the loose match that makes short names hit unrelated merchants today.

**As built:** step 3 also covers one-word saved names, as whole words ("swiggy" matches the SMS merchant "SWIGGY BANGALORE"; "ola" never matches "Coca Cola"), and a one-word UPI-style name may start with a saved name of 5+ letters ("swiggyupi"). Without this, SMS learning would stop working for most saved rules. The same `findSavedRule` is used by voice, SMS tagging (`predictTagForTransaction`, `getLearnedTag`) and the server (`classifyCategory`). History counts are kept on the phone only; a correction that must hold everywhere becomes a synced rule.

## The AI's part (server)

- The prompt also gets the person's custom tags and up to 50 of their rules, sent as merchant key → category only: no amounts, no history.
- Its output is checked:
  - the category must be a built-in or one of their tags;
  - the merchant must have been said;
  - the cited evidence word must appear in the sentence.
  - Anything that fails a check is dropped, not repaired.
- The engine runs **before** the AI on the phone. When it's confident (≥ 0.90 on both merchant and category), the AI isn't called at all: quicker, cheaper, and it works when the AI is paused.

## Every case it must handle

Each row becomes benchmark cases:

| Case | Example | Expected |
|---|---|---|
| Hindi brand | स्विग्गी पर ₹400 | Swiggy · Food |
| Hinglish | swiggy pe 400 diye | Swiggy · Food |
| Misheard brand | "swigy", "zomoto", "amezon" | Swiggy / Zomato / Amazon |
| Brand that's also a word | "ola se ghar aaya 250" / "ओला पड़ा" | Ola · Travel / not a payment |
| Category word only | "dawai 300", "petrol 500", "kiraya 8000" | Medical / Fuel / Rent |
| Brand + different word | "Amazon pe dawai 300" | Saved rule, else Medical, with Shopping as a chip |
| Person | "Rahul ko 2000 bheje", "मम्मी को 500" | Rahul / Mummy · Money transfer |
| Person + purpose | "Rahul ko kiraya 8000" | Rahul · Rent |
| Credit from a brand | "Amazon refund 499 aaya" | Amazon · Refund (money in) |
| Salary | "salary aayi 45000" | Salary |
| Own accounts | "SBI se Kotak 5000 dale" | Self transfer |
| Custom tag | "gym 1500" when "Gym" exists | Gym |
| Saved rule | Rule "Sharma store → Groceries" | Groceries, always |
| Two payments in one sentence | "chai 20 aur samosa 30" | Two drafts, both Food |
| Unknown everything | "xyz 200" | No guess: "Choose a category" + 3 options |
| Local shop in Hindi | "शर्मा जनरल स्टोर 640" | Sharma General Store · Groceries (category word "general store") |
| Numbers in a name | "99 store se 99" | Name "99 Store", amount 99 |
| Devanagari digits | "चाय ४०" | Chai · Food · ₹40 |
| AI paused / offline / slow / limit reached | any | Engine result alone; nothing blocks saving |
| Old server | any | Engine result; the app never depends on a new endpoint |
| Rules not loaded yet (first launch) | any | Cached rules; refreshed in the background |
| Corrupt rule cache | any | Rebuilt from the server; until then the engine without rules |
| Engine throws | any | Caught: "Choose a category", saving still works, error counted |

## Quality gates (run in CI, block a release)

- **Benchmark:** grow `voiceCorpus.json` from 211 to 1,500+ labelled sentences (merchant display + category). Mix: Hindi, Hinglish, English, misspellings, people, credits, custom tags. Written by us from real patterns, never users' real sentences.
- **Thresholds:**
  - category ≥ 97% overall;
  - brands 100%;
  - saved-rule cases 100%;
  - merchant display ≥ 98%.
- **No regressions:** a case that passed may not start failing (per-case snapshot).
- **Rule property test:** generate random rules and sentences; a matching saved rule must always win.
- **Fuzz:** 10,000 random strings (mixed scripts, emoji, very long). The engine never throws and always returns a valid category.
- **Parity:** the phone and server copies are identical, the same way `voiceParser.ts` is checked.

## Watching it in production (counts only, no sentences)

- Extend `core.voice_feedback` with which source decided the category and whether the person changed it: day, source, confidence band, corrected yes/no.
- Add an admin view next to voice accuracy: correction rate per source. If any source is over 5% for a day, check that source first.

## Phases

| Phase | What | Effort |
|---|---|---|
| **0. Quick fix** | Unicode-safe `normalizeMerchantName`. Devanagari aliases for the top 60 brands. Transliterated name passed to `predictTag`. Fixes the स्विग्गी → Misc case now. | 1–2 days |
| **1. Engine** | `categoryEngine.ts` + `merchantDictionary.ts` (500 brands), transliteration, sound keys, scoring, both copies + parity test | 1 week |
| **2. Voice uses it** | Phone runs it first (skips the AI when confident). Server validates the AI's pick with it. Review screen shows the reason, the "Check category" chips and English names. Setting for names as said. | 1 week |
| **3. One learning loop** | Corrections become synced rules and aliases. Move the phone-only notes over. Stricter rule matching. | 4–5 days |
| **4. Benchmark & CI** | 1,500 cases, thresholds, fuzz, property test, telemetry + admin view | 1 week, then ongoing |
| **5. Everywhere** | The same engine for SMS, scans and manual entry (one set of rules for the whole app) | later |

## Decisions needed

1. **Your saved rule vs. what you said for this payment:** the plan lets the saved rule win and offers the spoken word as a chip. Or should the spoken word win?
2. **English names by default**, with a setting to keep them as said: OK?
3. **Phase 0 first** as a quick release, then the engine?
