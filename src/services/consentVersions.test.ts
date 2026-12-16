import assert from 'node:assert';
import { test } from 'node:test';
import { compareVersions, consentIsOutdated, withoutConsent } from './consentVersions.ts';

const NOW = { terms: '2.4', privacy: '2.8' };

test('compares dotted versions numerically', () => {
  assert.equal(compareVersions('2.4', '2.4'), 0);
  assert.equal(compareVersions('2.3', '2.4'), -1);
  assert.equal(compareVersions('2.10', '2.9'), 1);
  assert.equal(compareVersions('2', '2.0'), 0);
});

test('never asks when the server sent no consent fields', () => {
  assert.equal(consentIsOutdated({}, NOW), false);
});

test('asks people who agreed to older versions or never confirmed 18+', () => {
  assert.equal(consentIsOutdated({ termsVersion: null, privacyVersion: null, ageConfirmedAt: null }, NOW), true);
  assert.equal(consentIsOutdated({ termsVersion: '2.4', privacyVersion: '2.8', ageConfirmedAt: null }, NOW), true);
  assert.equal(consentIsOutdated({ termsVersion: '2.3', privacyVersion: '2.8', ageConfirmedAt: 1 }, NOW), true);
  assert.equal(consentIsOutdated({ termsVersion: '2.4', privacyVersion: '2.7', ageConfirmedAt: 1 }, NOW), true);
});

test('does not ask when current, or newer from another phone', () => {
  assert.equal(consentIsOutdated({ termsVersion: '2.4', privacyVersion: '2.8', ageConfirmedAt: 1 }, NOW), false);
  assert.equal(consentIsOutdated({ termsVersion: '2.5', privacyVersion: '2.9', ageConfirmedAt: 1 }, NOW), false);
});

test('a profile that loaded before the person agreed does not undo the agreement', () => {
  const onPhone = { name: 'A', termsAccepted: true, termsAcceptedAt: 2, termsVersion: '2.4', privacyVersion: '2.8', ageConfirmedAt: 1 };
  const stale = { name: 'B', termsAccepted: false, termsAcceptedAt: null, termsVersion: '2.3', privacyVersion: '2.7', ageConfirmedAt: null };
  const merged = { ...onPhone, ...withoutConsent(stale) };
  assert.equal(merged.name, 'B');
  assert.equal(merged.termsAccepted, true);
  assert.equal(consentIsOutdated(merged, NOW), false);
});
