"""Builds src/services/voiceCorpus.json: spoken sentences and what the voice reader must get
from each. Phone and server tests both run it. Re-run after changing the lists below:
    python scripts/build-voice-corpus.py
Every sentence is written the way people say it; the expected values are what a person would
fill in by hand from that sentence."""
import itertools, json, os

KOTAK, SBI, BOB, HDFC1, HDFC2, CASH = (
    'Kotak Mahindra Bank ••6341', 'State Bank of India ••0918', 'Bank of Baroda ••5604',
    'HDFC Bank ••4421', 'HDFC Bank ••7788', 'Cash')
ACCOUNTS = [KOTAK, SBI, BOB, HDFC1, HDFC2, CASH]

# How each account is said, in Latin script
BANKS = [
    ('sbi', SBI), ('state bank', SBI), ('s b i', SBI), ('yono', SBI),
    ('baroda', BOB), ('bank of baroda', BOB), ('bob', BOB),
    ('kotak', KOTAK), ('kotak 811', KOTAK),
    ('hdfc 4421', HDFC1), ('hdfc 7788', HDFC2),
    ('cash', CASH), ('nakad', CASH),
]
# Payee as said -> note expected
PAYEES = [('swiggy', 'Swiggy'), ('zomato', 'Zomato'), ('amazon', 'Amazon'), ('uber', 'Uber'),
          ('petrol', 'Petrol'), ('chai', 'Chai'), ('blinkit', 'Blinkit'), ('netflix', 'Netflix'),
          ('jio', 'Jio'), ('dmart', 'Dmart')]
AMOUNTS = [('450', 450), ('1200', 1200), ('99', 99), ('2499', 2499), ('₹350', 350), ('5000', 5000)]

ENGLISH = [
    'spent {amt} on {p} from {bank}',
    'paid {amt} for {p} using {bank}',
    'paid {amt} to {p} via {bank}',
    'bought {p} for {amt} from {bank}',
    '{p} {amt} rupees {bank}',
]
HINGLISH = [
    '{bank} se {amt} rupaye {p} pe kharch kiye',
    'maine {bank} se {amt} ka {p} liya',
    '{p} ke liye {amt} diye {bank} se',
    '{amt} rupaye ka {p} {bank} wale account se',
]

cases = []

def add(text, **expect):
    cases.append({'text': text, 'expect': expect})

# 1. Every way of saying the bank x a payee x an amount, in English and Hinglish
combos = list(itertools.product(range(len(BANKS)), range(len(PAYEES))))
for k, (bi, pi) in enumerate(combos):
    spoken, label = BANKS[bi]
    word, note = PAYEES[pi]
    amt_text, amt = AMOUNTS[k % len(AMOUNTS)]
    tmpl = (ENGLISH + HINGLISH)[k % (len(ENGLISH) + len(HINGLISH))]
    add(tmpl.format(amt=amt_text, p=word, bank=spoken), amount=amt, account=label, merchant=note, type='debit')

# 2. No account said: no guess
for word, note in PAYEES:
    add(f'spent 300 on {word}', amount=300, account=None, merchant=note)
    add(f'{word} pe 150 rupaye kharch kiye', amount=150, account=None, merchant=note)

# 3. The word "bank" alone, and two HDFC accounts with no digits
for t in ['paid 500 at the bank for locker', 'bank mein 2000 jama kiye', 'withdrew 3000 from the bank atm']:
    add(t, account=None)
for t in ['spent 800 on amazon from hdfc', 'hdfc card se 450 ka swiggy', 'paid 1200 using my hdfc card']:
    add(t, account=None)

# 4. Amounts said as words
WORD_AMOUNTS = [('dhai sau', 250), ('dedh sau', 150), ('sava sau', 125), ('do hazaar', 2000), ('paanch sau', 500),
                ('five hundred', 500), ('two thousand', 2000), ('ek lakh', 100000), ('saade teen sau', 350), ('2k', 2000)]
for i, (w, v) in enumerate(WORD_AMOUNTS):
    word, note = PAYEES[i % len(PAYEES)]
    add(f'{w} rupaye ka {word} sbi se', amount=v, account=SBI, merchant=note)

# 5. Devanagari
DEV_BANKS = [('एसबीआई', SBI), ('कोटक', KOTAK), ('बड़ौदा', BOB), ('स्टेट बैंक', SBI)]
DEV_PAYEES = [('चाय', 'चाय'), ('पेट्रोल', 'पेट्रोल'), ('दूध', 'दूध')]
for (db, label), (dp, note), (_, amt) in zip(itertools.cycle(DEV_BANKS), DEV_PAYEES * 4, AMOUNTS * 2):
    add(f'{db} से {amt} रुपये {dp} पर खर्च किए', amount=amt, account=label, merchant=note)

# 6. Money in
for spoken, label in [('sbi', SBI), ('kotak', KOTAK), ('baroda', BOB)]:
    add(f'salary 45000 received in {spoken}', amount=45000, account=label, type='credit')
    add(f'{spoken} mein 2000 aaye rahul se', amount=2000, account=label, type='credit')
    add(f'refund of 899 from amazon credited to {spoken}', amount=899, account=label, type='credit')

# 7. Yesterday
for t in ['kal sbi se 400 ka petrol', 'yesterday spent 650 on zomato from kotak', 'kal 120 ki chai cash']:
    add(t, date='yesterday')

# 8. The last 4 digits are not the amount
for t, v, a in [('paid 300 from hdfc 4421 for medicines', 300, HDFC1), ('7788 wale hdfc se 1500 ka amazon', 1500, HDFC2),
                ('kotak 6341 se 999 netflix', 999, KOTAK)]:
    add(t, amount=v, account=a)

# 9. Unclear sentences the phone must hand to the AI
for t in ['spent 450 on swiggy from esbiai', 'paid 300 to rahul for the movie tickets yesterday',
          'dinner at barbeque nation 3400 from icici', 'chai 20 aur auto 50', 'स्विगी पे 450 रुपये',
          'gave sharma ji 500 for the society maintenance and water bill']:
    add(t, onPhone=False)

# 10. Everyday phrasing with cards, orders and dots
for t, amt, acc, note in [
    ('uber ride 230 sbi card', 230, SBI, 'Uber'),
    ('zomato order 540 paid with kotak debit card', 540, KOTAK, 'Zomato'),
    ('petrol bharwaya 1000 ka baroda se', 1000, BOB, 'Petrol'),
    ('netflix subscription 649 hdfc 4421', 649, HDFC1, 'Netflix'),
    ('amazon se 1299 ka order sbi credit card se', 1299, SBI, 'Amazon'),
    ('blinkit groceries 860 from bob', 860, BOB, 'Blinkit'),
    ('jio recharge 299 kotak se', 299, KOTAK, 'Jio'),
    ('swiggy instamart 430 via yono', 430, SBI, 'Swiggy'),
    ('uber 180 s.b.i. se', 180, SBI, 'Uber'),
    ('S.B.I se 500 ka petrol', 500, SBI, 'Petrol'),
    ('chai 30 rupaye nakad', 30, CASH, 'Chai'),
    ('dmart 2150 kotak 811 card', 2150, KOTAK, 'Dmart'),
]:
    add(t, amount=amt, account=acc, merchant=note)

out = {'accounts': ACCOUNTS, 'cases': cases}
path = os.path.join(os.path.dirname(__file__), '..', 'src', 'services', 'voiceCorpus.json')
with open(path, 'w', encoding='utf-8', newline='\n') as f:
    json.dump(out, f, ensure_ascii=False, indent=1)
print(f'{len(cases)} sentences written')
