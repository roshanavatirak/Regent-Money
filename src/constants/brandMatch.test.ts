import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchBrand } from './brandMatch.ts';

test('finds a brand in bank text, UPI IDs and spelling slips', () => {
  assert.equal(matchBrand('ZOMATO LTD'), 'zomato');
  assert.equal(matchBrand('Payment', 'zomato@hdfcbank'), 'zomato');
  assert.equal(matchBrand('Jomato'), 'zomato');
  assert.equal(matchBrand('UBER INDIA SYSTEMS'), 'uber');
  assert.equal(matchBrand('Bharti Airtel Ltd'), 'airtel');
  assert.equal(matchBrand('LINKEDIN SINGAPORE PTE'), 'linkedin');
});

test('the more specific brand wins', () => {
  assert.equal(matchBrand('Swiggy Instamart'), 'instamart');
  assert.equal(matchBrand('SWIGGYINSTAMART'), 'instamart');
  assert.equal(matchBrand('Amazon Prime Video'), 'amazonprime');
  assert.equal(matchBrand('Google Play'), 'googleplay');
  assert.equal(matchBrand('JioHotstar'), 'jiohotstar');
  assert.equal(matchBrand('Flipkart Minutes'), 'flipkartminutes');
  assert.equal(matchBrand('Flipkart Internet'), 'flipkart');
});

test('short names only match whole words', () => {
  assert.equal(matchBrand('Motorola Store'), null);
  assert.equal(matchBrand('Ola Cabs'), 'ola');
  assert.equal(matchBrand('Canvas Shoes'), null);
  assert.equal(matchBrand('Canva Pty'), 'canva');
});

test('payment apps and people are not brands', () => {
  assert.equal(matchBrand('Google Pay'), null);
  assert.equal(matchBrand('Ravi Kumar', 'ravi@okaxis'), null);
  assert.equal(matchBrand('Amazon Pay', 'Ravi Kumar'), null);
  assert.equal(matchBrand(undefined, null, ''), null);
});
