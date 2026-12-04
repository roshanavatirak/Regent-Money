/**
 * Indian brands people name when they say a payment: the English name to show, its category, and
 * the other ways it gets said or misheard (Hindi script, speech-to-text slips).
 *
 * Two identical copies: src/services/merchantDictionary.ts (app) and
 * backend/src/ai/merchant-dictionary.ts (server). Edit the app copy, then run
 * `node scripts/sync-voice-parser.mjs`.
 *
 * Each line is "Name|alias,alias". The name itself is always an alias, written with and without
 * spaces. An alias that starts with "=" matches only exactly, never by sound or a one-letter slip:
 * for brands that are also everyday words ("Simpl" vs "simple"). Aliases of 4 letters or fewer
 * always match exactly only ("ola" never matches "kola").
 *
 * Not here on purpose: banks (they are accounts), payment apps (GPay, PhonePe, Paytm: how it was
 * paid, not who), and plain words that are categories ("chai", "petrol": see CATEGORY_WORDS).
 */

const BRANDS: Record<string, string[]> = {
  food: [
    'Swiggy|swigy,swiggi,swigi,स्विग्गी,स्विगी,स्वीगी', 'Zomato|zomoto,zometo,jomato,जोमैटो,जोमाटो,जमैटो',
    "Domino's|dominos,dominoz,domino,डोमिनोज,डोमिनोस", "McDonald's|mcdonalds,mcdonald,mcd,mac donalds,macdonalds,मैकडॉनल्ड्स,मैकडोनाल्ड्स,मैकडी",
    'KFC|केएफसी', 'Pizza Hut|पिज्जा हट', 'Burger King|बर्गर किंग', 'Subway|सबवे', 'Starbucks|starbuck,स्टारबक्स',
    'Cafe Coffee Day|ccd,कैफे कॉफी डे', "Haldiram's|haldirams,haldiram,हल्दीराम", 'Barbeque Nation|bbq nation,barbecue nation',
    'Chaayos|chayos', 'Chai Point|chaipoint', 'Third Wave Coffee|third wave', 'Blue Tokai', 'Wow Momo|wow momos',
    'Behrouz Biryani|behrouz', 'Faasos|fasos', 'Box8|box 8', 'EatSure|eat sure', 'Biryani Blues', 'Paradise Biryani',
    'Bikanervala|bikanerwala', 'Baskin Robbins|baskin', 'Naturals Ice Cream', 'Keventers', 'Theobroma',
    'Taco Bell|tacobell', "Wendy's|wendys", 'Dunkin|dunkin donuts', 'Krispy Kreme', 'Mad Over Donuts',
    'Saravana Bhavan|saravana', 'Sagar Ratna', 'Adyar Ananda Bhavan|a2b', "La Pino'z|lapinoz,la pinoz",
    'Oven Story|ovenstory', 'Belgian Waffle', 'Amul|अमूल', 'Burger Singh',
    'Goli Vada Pav', 'Jumboking|jumbo king', 'Costa Coffee', 'Tim Hortons', 'Magicpin|magic pin',
    'EazyDiner|eazy diner', 'Dineout|dine out', 'Rebel Foods', 'Chili’s|chilis', 'Hard Rock Cafe', 'Punjab Grill',
    'Moti Mahal', 'Kwality Walls|kwality', 'Cream Stone', 'Mainland China', 'Wok Express', 'Chinese Wok',
    'Momo Mia', 'Burger Farm', 'Sbarro', 'Papa John’s|papa johns', 'Pizza Express', 'Itsy Bitsy',
    'Monginis', 'Cakezone|cake zone', 'Bakingo', 'Brownie Point', 'Chicking', 'Rolls Mania|rollsmania',
    'Hocco', 'Anand Sweets', 'Bikaner Sweets', 'Ganguram', 'Kanti Sweets', 'Rameshwaram Cafe',
    'Vasudev Adigas|adigas', 'MTR', 'Udupi', 'Irani Cafe', 'Leopold Cafe',
  ],
  groceries: [
    'Blinkit|blinkint,blinket,ब्लिंकिट,ब्लिंकइट', 'Zepto|zepto,जेप्टो', 'Swiggy Instamart|instamart,इंस्टामार्ट',
    'BigBasket|bbnow,बिगबास्केट,बिगबास्किट', 'Dunzo|डंजो', 'DMart|d mart,डीमार्ट', 'JioMart|जियोमार्ट',
    'Reliance Fresh', 'Smart Bazaar|smart bazar,reliance smart', 'More Supermarket|more retail,more megastore',
    "Spencer's|spencers", "Nature's Basket|natures basket", 'Star Bazaar', 'Big Bazaar', 'Vishal Mega Mart|vishal mart',
    'Ratnadeep', 'Heritage Fresh', 'Country Delight|countrydelight', 'Milkbasket|milk basket',
    'FreshToHome|fresh to home', 'Licious', 'Otipy', 'Easyday|easy day', 'Spar Hypermarket|=spar', 'Lulu Hypermarket|lulu mall,=lulu',
    'Nilgiris', 'Metro Cash and Carry|metro cash', 'Amazon Fresh', 'Flipkart Minutes', 'Grofers',
    'Kirana King', 'Mother Dairy|motherdairy', 'Super Daily|supr daily', 'Akshayakalpa', 'Sid’s Farm|sids farm', 'Pluckk|pluck', 'Kisankonnect',
    'Daily Ninja', 'Apna Bazar|apna bazaar', 'Food Bazaar', 'Hypercity',
  ],
  shopping: [
    'Amazon|amazon,amezon,amazone,amzn,अमेजन,अमेजॉन,एमेजॉन', 'Flipkart|flipcart,फ्लिपकार्ट,फ्लिपकाट',
    'Myntra|mintra,मिंत्रा,मिन्त्रा', 'Ajio|अजियो', 'Meesho|मीशो', 'Nykaa|nyka,naika,नायका,नाइका', 'Tata Cliq|tatacliq',
    'Snapdeal', 'Shopsy', 'FirstCry|first cry', 'Lenskart|lens kart,लेंसकार्ट', 'Croma|क्रोमा', 'Reliance Digital',
    'Vijay Sales', 'Decathlon|डेकाथलॉन,डेकाथलन', 'IKEA|आइकिया', 'Pepperfry', 'Urban Ladder', 'Westside',
    'Pantaloons', 'Max Fashion', 'Lifestyle Store', 'Shoppers Stop', 'Zara', 'H&M|h and m,hnm', 'Uniqlo', 'Bata',
    'Puma', 'Nike', 'Adidas', 'Reebok', 'Skechers', 'Woodland', "Levi's|levis", 'Fabindia|fab india', 'Biba',
    'Manyavar', '=Raymond', 'Allen Solly', 'Peter England', 'Van Heusen', 'Louis Philippe', 'Reliance Trends',
    'Zudio', 'V-Mart|vmart,v mart', 'Tanishq|tanishk,तनिष्क', 'Kalyan Jewellers', 'Malabar Gold',
    'CaratLane|carat lane', '=Titan', 'Fastrack', 'Apple Store|iphone', 'Samsung', 'Xiaomi|mi store', 'OnePlus|one plus',
    'boAt Lifestyle|boat headphones', 'Mamaearth|mama earth', 'Purplle', 'The Body Shop|body shop',
    'Bewakoof', 'The Souled Store|souled store', 'Hamleys', 'Crossword', 'Archies', 'Miniso', 'Wakefit',
    'Sleepwell', 'Home Centre', 'Clovia', 'Zivame', 'Jockey', 'Campus Shoes', 'Red Tape', 'Liberty Shoes',
    'Hush Puppies', 'Poorvika', 'Sangeetha Mobiles', 'Bajaj Electronics', 'Lotus Electronics',
    'Sony Center', 'LG Store', 'Asus Store', 'Dell Store', 'HP World', 'Lenovo Store', 'Realme', 'Vivo', 'Oppo',
    'Motorola', 'Nokia', 'JBL', 'Bose', 'Philips', 'Havells', '=Prestige', 'Hawkins', 'Milton',
    'Borosil', 'Cello', 'Tupperware', 'Godrej Interio', 'Nilkamal', 'Damro', 'Royaloak|royal oak',
    'Sabyasachi', 'Global Desi', 'W for Woman', 'Aurelia', 'Meena Bazaar', 'Kalaniketan',
    'Nalli', 'Pothys', 'Chennai Silks', 'Mufti', 'Spykar', 'Pepe Jeans', 'Wrangler', 'Lee Cooper', 'US Polo|uspa',
    'Tommy Hilfiger', 'Calvin Klein', 'Jack and Jones|jack jones', 'Vero Moda', 'Forever 21',
    'Marks and Spencer|m and s,marks spencer', 'Superdry', 'Crocs', 'Metro Shoes', 'Mochi Shoes',
    'Khadim', 'Paragon', 'Relaxo', 'Sparx', 'Asian Shoes', 'Wildcraft', 'American Tourister', 'Safari Bags',
    'VIP Bags', 'Samsonite', 'Skybags', 'Titan Eye Plus|titan eye', 'Specsmakers', 'Bluestone|blue stone',
    'PC Jeweller', 'Joyalukkas', 'Senco Gold', 'Giva', 'Mia by Tanishq',
    'Myglamm|my glamm', 'Plum Goodness', 'Minimalist', 'Forest Essentials', 'Kama Ayurveda',
    'Bath and Body Works', 'Sephora', 'Health and Glow', 'Daiso', 'Mumuso',
    'Decathlon Sports', 'Sports Station', 'Hero Cycles', 'Firefox Bikes', 'Amazon Pay',
  ],
  travel: [
    'IRCTC|आईआरसीटीसी', 'MakeMyTrip|make my trip,mmt,मेकमायट्रिप', 'Goibibo|go ibibo', 'Cleartrip|clear trip', '=Yatra',
    'EaseMyTrip|ease my trip', 'ixigo|ixigo', 'RedBus|red bus,रेडबस', 'AbhiBus|abhi bus', 'Airbnb|air bnb', 'OYO|oyo rooms,ओयो',
    'Booking.com|booking com', 'Agoda', 'Treebo', 'FabHotels|fab hotels', 'IndiGo|indigo airlines,इंडिगो',
    'Air India|एयर इंडिया', 'Vistara', 'SpiceJet|spice jet', 'Akasa Air|akasa', 'Air India Express', 'Taj Hotels|taj hotel',
    'Marriott', 'ITC Hotels', 'Zostel', 'Thomas Cook', 'Confirmtkt|confirm ticket', 'Trainman', 'RailYatri|rail yatri',
    'Indian Railways', 'Hyatt', 'Radisson', 'Lemon Tree', 'Ginger Hotels', 'Novotel', 'Holiday Inn', 'Ibis',
    'Club Mahindra', 'Sterling Holidays', 'SOTC', 'Kesari Tours', 'Veena World', 'Emirates', 'Qatar Airways',
    'Singapore Airlines', 'Etihad', 'Lufthansa', 'British Airways', 'Alliance Air', 'Star Air', 'Fly91',
    'Kerala RTC|ksrtc', 'MSRTC', 'UPSRTC', 'Rajasthan Roadways', 'GSRTC', 'TSRTC', 'APSRTC', 'HRTC',
    'Zingbus', 'IntrCity|intercity smartbus', 'NueGo', 'FlixBus',
  ],
  transport: [
    'Uber|ubar,ऊबर,उबर', 'Ola|ola cabs,ola auto', 'Rapido|रैपिडो,रेपिडो', 'BluSmart|blu smart', 'Namma Yatri',
    'Yulu', 'Bounce Bike|bounce scooter', 'Vogo', 'Quick Ride|quickride', 'BlaBlaCar|bla bla car', 'Delhi Metro|dmrc',
    'Mumbai Metro', 'Namma Metro|bmrcl', 'Hyderabad Metro', 'Chennai Metro', 'Kolkata Metro', 'BEST Bus|best bus',
    'FASTag|fast tag', 'Park+|park plus', '=Porter', 'Zoomcar|zoom car', 'Revv', 'Meru Cabs|meru', 'Savaari',
    'InDrive|indriver', 'Shuttl', 'Ather Grid', 'Tata Power EZ Charge', 'Statiq', 'Mumbai Local',
    'Delhi Transport|dtc', 'BMTC', 'Jugnoo', 'Gozo Cabs',
  ],
  fuel: [
    'Indian Oil|iocl,indianoil', 'Bharat Petroleum|bpcl', 'HP Petrol Pump|hpcl,hindustan petroleum,hp pump',
    '=Shell', 'Nayara Energy|nayara,essar petrol', 'Jio-bp|jio bp,jiobp', 'IndianOil Servo',
  ],
  subscriptions: [
    'Netflix|netflics,नेटफ्लिक्स', 'Hotstar|disney hotstar,jiohotstar,jio hotstar,हॉटस्टार', 'Prime Video|amazon prime',
    'Spotify|स्पॉटिफाई,स्पोटिफाई', 'YouTube Premium|youtube,यूट्यूब', 'SonyLIV|sony liv', 'ZEE5|zee 5,zee five',
    'JioCinema|jio cinema', 'Gaana Plus|=gaana', 'JioSaavn|saavn', 'Wynk', 'Apple Music', 'Audible', 'Kindle Unlimited|kindle',
    'Google One', 'iCloud|icloud', 'Microsoft 365|office 365', 'Adobe', 'Canva', 'LinkedIn Premium|linkedin',
    'Notion', 'Dropbox', 'Times Prime', 'ChatGPT|openai,chat gpt', 'Claude Pro', 'Gemini Advanced',
    'Tinder', 'Bumble', 'ALTBalaji|alt balaji', 'MX Player', 'Crunchyroll', 'Discovery Plus',
    'Lionsgate Play', 'Hoichoi', 'Sun NXT|sunnxt', 'Voot', 'Eros Now', 'Shemaroo', 'Apple TV', 'Xbox Game Pass',
    'PlayStation Plus|ps plus', 'Swiggy One', 'Zomato Gold', 'Flipkart Plus', 'Truecaller Premium|truecaller',
    'Grammarly', 'Github Copilot|copilot', 'Patreon', 'Substack', 'The Hindu|hindu epaper',
    'Times of India|toi', 'Economic Times|et prime', 'Hindustan Times', 'Indian Express',
  ],
  entertainment: [
    'BookMyShow|book my show,bms,बुकमायशो', 'PVR|pvr inox,inox', 'Cinepolis', 'District App|zomato district',
    'Paytm Insider', '=Steam', 'PlayStation Store|psn', 'Xbox', 'Google Play|play store', 'App Store|apple app store',
    'Dream11|dream 11,ड्रीम11', 'MPL', 'Zupee', 'WinZO|winzo', 'Timezone', 'Smaaash|smash', 'Wonderla', 'Imagica',
    'Adlabs', 'Essel World|esselworld', 'Kingdom of Dreams', 'Snow World', 'Ramoji Film City|ramoji',
    'Carnival Cinemas', 'Miraj Cinemas', 'Movietime', 'Rajhans Cinemas', 'Fun Cinemas', 'Big Cinemas',
    'Funcity', 'Bowling Co', 'Hamleys Play', 'Kidzania', 'Sky Jumper', 'Trampoline Park',
  ],
  recharge: [
    'Jio|jio recharge,जियो', 'Airtel|एयरटेल', 'Vi|vodafone,vodafone idea,वोडाफोन', 'BSNL|बीएसएनएल', 'MTNL',
    'Tata Play|tata sky,tatasky,टाटास्काई,टाटा प्ले', 'Dish TV|dishtv,डिशटीवी', 'Sun Direct', 'd2h|videocon d2h',
    'Airtel Digital TV|airtel dth',
  ],
  bills: [
    'ACT Fibernet|act broadband', 'Hathway', 'Excitel', 'JioFiber|jio fiber,jio fibre', 'Airtel Xstream|xstream,airtel fiber',
    'Tikona', 'You Broadband', 'Spectra', 'Alliance Broadband', 'GTPL', 'Den Broadband', 'Asianet Broadband',
    'Airtel Postpaid', 'Jio Postpaid',
  ],
  utilities: [
    'Tata Power', 'Adani Electricity', 'BESCOM', 'MSEDCL|mahavitaran', 'BSES', 'TPDDL|tata power delhi', 'CESC',
    'Torrent Power', 'Mahanagar Gas|mgl', 'Indraprastha Gas|igl', 'Gujarat Gas', 'Indane|indane gas', 'HP Gas',
    'Bharat Gas', 'Delhi Jal Board|djb', 'TANGEDCO|tneb', 'UPPCL', 'KSEB', 'WBSEDCL', 'TSSPDCL', 'APSPDCL',
    'PSPCL', 'JVVNL', 'DHBVN', 'MPEB|mpeb', 'CSPDCL', 'BWSSB', 'HMWSSB', 'Adani Total Gas', 'Sabarmati Gas',
  ],
  medical: [
    'PharmEasy|pharm easy,farmeasy,फार्मईजी,फार्मइजी', 'Netmeds|net meds,नेटमेड्स', 'Apollo Pharmacy|apollo,अपोलो',
    '1mg|tata 1mg,one mg', 'MedPlus|med plus', 'Truemeds|true meds', 'Practo', '=Fortis', 'Max Hospital|max healthcare',
    'Manipal Hospital|manipal hospitals', 'Narayana Health', 'AIIMS|एम्स', 'Medanta', 'Dr Lal PathLabs|lal pathlabs,lal path labs',
    'Thyrocare', 'Metropolis', 'SRL Diagnostics', 'Healthians', 'Wellness Forever', 'Frank Ross', 'Davaindia|dava india',
    'Jan Aushadhi', 'Apollo Hospital', 'Aster Hospital|aster', 'Kokilaben Hospital|kokilaben', 'Lilavati Hospital',
    'Ruby Hall', 'Sir Ganga Ram|ganga ram hospital', 'Columbia Asia', 'Cloudnine', 'Rainbow Hospital', 'Motherhood',
    'Vasan Eye Care', 'Sankara Nethralaya', 'Eye Q', 'Clove Dental', 'Sabka Dentist', 'Tata Memorial',
    'Care Hospitals', 'Yashoda Hospital', 'KIMS', 'Ozone Pharmacy', 'Guardian Pharmacy', 'Noble Plus',
    'Mfine', 'Tata Health', 'Redcliffe Labs', 'Orange Health', 'Pristyn Care', 'Cure.fit Care',
  ],
  education: [
    "Byju's|byjus,बायजूस", 'Unacademy', 'Vedantu', 'Physics Wallah|physicswallah,pw app', 'Coursera', 'Udemy', 'upGrad|up grad',
    'Simplilearn', 'Great Learning', 'Scaler', 'Duolingo', 'Allen Career|allen institute', 'Aakash Institute|aakash',
    'FIITJEE', 'Toppr', 'Testbook', 'Adda247', 'Classplus', 'Skillshare', 'Masterclass', 'Chegg', 'Doubtnut',
    'Embibe', 'Extramarks', 'Cuemath', 'WhiteHat Jr', 'Planet Spark', 'Brainly', 'Made Easy', 'Vision IAS',
    'Drishti IAS', 'Resonance', 'Motion Education', 'Career Launcher', 'TIME Institute', 'IMS Learning',
  ],
  fitness: [
    'Cult.fit|cultfit,cult fit,=cult', "Gold's Gym|golds gym", 'Anytime Fitness', 'HealthifyMe|healthify',
    'Fitternity', 'Snap Fitness', 'Talwalkars', 'Fitpass', 'Crossfit', 'Fittr', 'Ultrahuman', 'Hrx',
  ],
  personal: [
    'Urban Company|urbancompany,urban clap,urbanclap,अर्बनकंपनी,अर्बनक्लैप',
    'Lakme Salon', 'Naturals Salon', 'Jawed Habib', 'Green Trends', 'Toni and Guy|toni guy', 'Enrich Salon', 'Looks Salon',
    'YLG Salon|ylg', 'Bodycraft', 'Sugar Cosmetics', 'MAC Cosmetics', 'Lakme Store', 'O2 Spa', 'Kaya Clinic', 'VLCC', 'Bblunt', 'Juice Salon', 'Geetanjali Salon',
  ],
  services: [
    'Housejoy', 'Sulekha', 'Blue Dart|bluedart', 'Delhivery',
    'DTDC', 'India Post|speed post', 'Shiprocket', 'Uclean', 'Pressto', 'Justdial|just dial', 'Snabbit', 'Pronto',
    'Bosch Car Service', 'GoMechanic|go mechanic', 'Maruti Service', 'Hero Service', 'Honda Service', 'Xpressbees',
    'Ecom Express', 'Professional Couriers', 'Trackon',
  ],
  insurance: [
    'LIC|lic india,एलआईसी', 'Policybazaar|policy bazaar', 'Acko', 'Digit Insurance|go digit', 'HDFC Life', 'HDFC Ergo',
    'ICICI Lombard', 'ICICI Prudential', 'SBI Life', 'SBI General', 'Max Life', 'Star Health', 'Niva Bupa|max bupa',
    'Care Health', 'Bajaj Allianz', 'Tata AIG', 'Kotak Life', 'Aditya Birla Health', 'Reliance General', 'New India Assurance',
    'United India Insurance', 'Oriental Insurance', 'National Insurance', 'PNB MetLife', 'Aegon Life', 'Bharti AXA',
    'Future Generali', 'Royal Sundaram', 'Cholamandalam MS', 'Edelweiss Tokio', 'Tata AIA', 'Canara HSBC Life',
  ],
  investment: [
    'Zerodha|kite zerodha', 'Groww|grow app', 'Upstox', 'Angel One|angel broking', 'Paytm Money', 'Kuvera', 'INDmoney|ind money',
    'Smallcase', 'ET Money', 'Dhan App', '5paisa|five paisa', 'Motilal Oswal', 'Sharekhan', 'ICICI Direct', 'HDFC Securities',
    'Kotak Securities', 'Jar App', 'Scripbox', 'Coin by Zerodha', 'Fi Money', 'Stockal', 'Vested', 'Wint Wealth', 'Gullak',
    'SafeGold', 'MMTC PAMP', 'Augmont', 'Sovereign Gold Bond|sgb', 'NPS', 'PPF', 'Mutual Fund Utility|mfu',
  ],
  emi_loans: [
    'Bajaj Finserv|bajaj finance', 'KreditBee|kredit bee', 'LazyPay|lazy pay', '=Simpl', 'MoneyView|money view', 'Navi Loan',
    'Home Credit', 'Tata Capital', 'HDB Financial', 'Muthoot Finance|muthoot', 'Manappuram', 'Fibe|early salary', 'ZestMoney',
    'CASHe', 'PaySense', 'mPokket', 'Kissht', 'Dhani', 'IIFL Finance', 'Poonawalla Fincorp', 'L&T Finance|l and t finance,lt finance', 'Mahindra Finance',
    'Shriram Finance', 'Hero FinCorp', 'TVS Credit', 'Aditya Birla Finance', 'Indiabulls', 'LIC Housing',
  ],
  // Paying OneCard is paying its credit card bill
  card_bill: ['OneCard|one card'],
  // Known names with no category of their own: CRED pays card bills, rent, school fees and more
  miscellaneous: ['CRED|cred app'],
  financial_services: ['Jupiter Money', 'CIBIL', 'Experian', 'ClearTax|clear tax', 'Tax2Win'],
  donation: [
    'PM Cares', 'GiveIndia|give india', 'Ketto', 'Milaap', 'Akshaya Patra', 'ISKCON|इस्कॉन', 'Tirupati Balaji|ttd,tirumala',
    'Siddhivinayak', 'Shirdi Sai|sai baba sansthan', 'Vaishno Devi', 'Golden Temple', 'HelpAge India', 'Smile Foundation',
    'Goonj', 'UNICEF', 'WWF India', 'Ramakrishna Mission',
  ],
  rent: ['NoBroker|no broker', 'Housing.com|housing com', 'MagicBricks|magic bricks', 'NestAway', 'Stanza Living', 'Zolo', 'Colive', 'OYO Life'],
  tax: ['Income Tax Department|income tax dept', 'GST Portal'],
  gifts: ['Ferns N Petals|fnp,ferns and petals', 'IGP', 'Winni'],
};

export interface Brand {
  /** The English name to show: "Swiggy". */
  name: string;
  /** Its category id. */
  category: string;
}

const NUKTA_LETTERS = 'कखगजडढफय';

/** Hindi letters with a nukta dot (ज़, written as one character or two) as the plain letter (ज). */
const withoutNukta = (s: string): string =>
  s.replace(/[\u0958-\u095F]/g, (c) => NUKTA_LETTERS[c.charCodeAt(0) - 0x0958]).replace(/\u093C/g, '');

/** Lower case, letters and digits of any script, one space between words. */
export const aliasForm = (s: string): string =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s\u00C0-\u024F\u0900-\u0963\u0966-\u097F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Every alias (spaced and squashed) -> brand, and the aliases that may also match by sound. */
const build = () => {
  const exact = new Map<string, Brand>();
  const fuzzy: Array<{ alias: string; brand: Brand }> = [];
  const brands: Brand[] = [];
  for (const [category, lines] of Object.entries(BRANDS)) {
    for (const line of lines) {
      const [rawName, rest = ''] = line.split('|');
      const strictName = rawName.startsWith('=');
      const name = strictName ? rawName.slice(1) : rawName;
      const brand: Brand = { name, category };
      brands.push(brand);
      const aliases = [(strictName ? '=' : '') + name, ...rest.split(',').filter(Boolean)];
      for (const raw of aliases) {
        const strict = raw.startsWith('=');
        const form = withoutNukta(aliasForm(strict ? raw.slice(1) : raw));
        if (!form) continue;
        for (const f of new Set([form, form.replace(/ /g, '')])) {
          if (!exact.has(f)) exact.set(f, brand);
          if (!strict && f.length >= 5 && !f.includes(' ')) fuzzy.push({ alias: f, brand });
        }
      }
    }
  }
  return { exact, fuzzy, brands };
};

const INDEX = build();

/** Every brand in the dictionary. */
export const ALL_BRANDS: readonly Brand[] = INDEX.brands;

/** The brand for an exact alias ("swiggy", "स्विग्गी", "big basket", "bigbasket"), or null. */
export const brandByAlias = (alias: string): Brand | null => INDEX.exact.get(withoutNukta(aliasForm(alias))) ?? null;

/** Every exact alias (spaced and squashed forms) and its brand: for the accuracy benchmark. */
export const ALL_ALIASES: ReadonlyArray<{ alias: string; brand: Brand }> = [...INDEX.exact.entries()].map(([alias, brand]) => ({ alias, brand }));

/** Aliases of 5+ letters that may also match by sound or one slip. */
export const FUZZY_ALIASES: ReadonlyArray<{ alias: string; brand: Brand }> = INDEX.fuzzy;
