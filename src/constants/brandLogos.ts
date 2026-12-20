// src/constants/brandLogos.ts
//
// Brand logo images, by the ids in constants/brandMatch.ts. To add one: put a 192x192 PNG in
// assets/brands/<id>.png, add a line here, and add the brand and its names to BRANDS.

import type { ImageSourcePropType } from 'react-native';

/** One switch for every logo: EXPO_PUBLIC_BRAND_LOGOS=off (in .env or eas.json) shows tag icons instead. */
export const BRAND_LOGOS_ON = !/^(off|false|0|no)$/i.test((process.env.EXPO_PUBLIC_BRAND_LOGOS ?? 'on').trim());

export const BRAND_LOGOS: Record<string, ImageSourcePropType> = {
  airtel: require('../../assets/brands/airtel.png'),
  amazon: require('../../assets/brands/amazon.png'),
  amazonprime: require('../../assets/brands/amazonprime.png'),
  bigbasket: require('../../assets/brands/bigbasket.png'),
  bookmyshow: require('../../assets/brands/bookmyshow.png'),
  canva: require('../../assets/brands/canva.png'),
  chatgpt: require('../../assets/brands/chatgpt.png'),
  claude: require('../../assets/brands/claude.png'),
  district: require('../../assets/brands/district.png'),
  fastag: require('../../assets/brands/fastag.png'),
  flipkart: require('../../assets/brands/flipkart.png'),
  flipkartminutes: require('../../assets/brands/flipkartminutes.png'),
  google: require('../../assets/brands/google.png'),
  googleplay: require('../../assets/brands/googleplay.png'),
  instamart: require('../../assets/brands/instamart.png'),
  irctc: require('../../assets/brands/irctc.png'),
  jio: require('../../assets/brands/jio.png'),
  jiohotstar: require('../../assets/brands/jiohotstar.png'),
  linkedin: require('../../assets/brands/linkedin.png'),
  microsoft: require('../../assets/brands/microsoft.png'),
  nagpurmetro: require('../../assets/brands/nagpurmetro.png'),
  netflix: require('../../assets/brands/netflix.png'),
  ola: require('../../assets/brands/ola.png'),
  rapido: require('../../assets/brands/rapido.png'),
  sonyliv: require('../../assets/brands/sonyliv.png'),
  spotify: require('../../assets/brands/spotify.png'),
  swiggy: require('../../assets/brands/swiggy.png'),
  toing: require('../../assets/brands/toing.png'),
  uber: require('../../assets/brands/uber.png'),
  vi: require('../../assets/brands/vi.png'),
  youtube: require('../../assets/brands/youtube.png'),
  zee5: require('../../assets/brands/zee5.png'),
  zepto: require('../../assets/brands/zepto.png'),
  zomato: require('../../assets/brands/zomato.png'),
};
