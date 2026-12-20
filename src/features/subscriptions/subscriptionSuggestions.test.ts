import assert from 'node:assert';
import { test } from 'node:test';
import * as suggestions from './subscriptionSuggestions.ts';
const { suggestSubscriptionNames, isKnownName } = suggestions;

test('empty query suggests nothing', () => {
  assert.deepStrictEqual(suggestSubscriptionNames('  '), []);
});

test('names starting with the query come first, then word starts, then contains', () => {
  assert.deepStrictEqual(suggestSubscriptionNames('net'), ['Netflix', 'Internet / Wi-Fi']);
  assert.deepStrictEqual(suggestSubscriptionNames('pr').slice(0, 3), ['Amazon Prime', 'YouTube Premium', 'Claude Pro']);
  assert.deepStrictEqual(suggestSubscriptionNames('prime'), ['Amazon Prime']);
  assert.deepStrictEqual(suggestSubscriptionNames('hotstar'), ['JioHotstar']);
});

test('case and punctuation do not matter, and the list is capped', () => {
  assert.deepStrictEqual(suggestSubscriptionNames('YOUTUBE'), ['YouTube Premium']);
  assert.ok(suggestSubscriptionNames('a').length <= 5);
});

test('isKnownName matches whole names only', () => {
  assert.strictEqual(isKnownName('netflix '), true);
  assert.strictEqual(isKnownName('netfl'), false);
});

test('generic names get their own tag icon, others the Subscriptions one', () => {
  const { serviceIconFor } = suggestions;
  assert.deepStrictEqual(serviceIconFor('Internet / Wi-Fi'), { category: 'bills', icon: 'wifi' });
  assert.strictEqual(serviceIconFor('ACT broadband').icon, 'wifi');
  assert.strictEqual(serviceIconFor('Gym').icon, 'dumbbell');
  assert.strictEqual(serviceIconFor('Newspaper').icon, 'newspaper-variant-outline');
  assert.strictEqual(serviceIconFor('Apple Music').icon, 'music-note');
  assert.strictEqual(serviceIconFor('Apple iCloud+').icon, 'cloud-outline');
  assert.deepStrictEqual(serviceIconFor('Something else'), { category: 'subscriptions', icon: 'autorenew' });
});
