import assert from 'node:assert';
import { test } from 'node:test';
import { DEFAULT_CONTACT_INFO } from '../contactInfo.ts';
import { privacyContact, splitOfficer, termsContact } from './contact.ts';
import { buildPrivacy, buildTerms } from '../legalContent.ts';

test('splits the Grievance Officer into name and organisation', () => {
  assert.deepEqual(splitOfficer('Roshan Avatirak, RAO DEV STUDIOS'), { name: 'Roshan Avatirak', org: 'RAO DEV STUDIOS' });
  assert.deepEqual(splitOfficer('Jane Doe'), { name: 'Jane Doe' });
});

test('one email row when privacy and complaints share an inbox, two when they differ', () => {
  assert.equal(privacyContact(DEFAULT_CONTACT_INFO, 'en').primary.length, 1);
  const split = privacyContact({ ...DEFAULT_CONTACT_INFO, grievance: 'grievance@x.in' }, 'en');
  assert.deepEqual(split.primary.map((r) => r.value), ['privacy@raodevstudios.in', 'grievance@x.in']);
});

test('the reply promise is 24–48 hours in both languages', () => {
  assert.match(privacyContact(DEFAULT_CONTACT_INFO, 'en').reply ?? '', /24–48 hours/);
  assert.match(privacyContact(DEFAULT_CONTACT_INFO, 'hi').reply ?? '', /24 से 48/);
});

test('full policy row opens the live privacy link', () => {
  const link = privacyContact({ ...DEFAULT_CONTACT_INFO, privacyUrl: 'https://example.in/p' }, 'en').more?.find((r) => r.icon === 'link');
  assert.deepEqual(link?.action, { kind: 'url', url: 'https://example.in/p' });
  assert.equal(link?.value, 'example.in/p');
});

test('both documents carry their contact cards, in English and Hindi', () => {
  for (const lang of ['en', 'hi'] as const) {
    const p = buildPrivacy(DEFAULT_CONTACT_INFO, lang);
    const t = buildTerms(DEFAULT_CONTACT_INFO, lang);
    assert.ok(p.sections.at(-1)?.contact?.officer, `privacy ${lang}`);
    assert.ok(t.sections.at(-1)?.contact, `terms ${lang}`);
    assert.equal(p.sections.find((s) => s.list)?.list?.length, 12, `providers ${lang}`);
  }
  // The Hindi documents have the same sections as the English ones.
  assert.equal(buildPrivacy(DEFAULT_CONTACT_INFO, 'hi').sections.length, buildPrivacy(DEFAULT_CONTACT_INFO, 'en').sections.length);
  assert.equal(buildTerms(DEFAULT_CONTACT_INFO, 'hi').sections.length, buildTerms(DEFAULT_CONTACT_INFO, 'en').sections.length);
  const terms = termsContact(DEFAULT_CONTACT_INFO, 'en');
  assert.equal(terms.primary[0].value, 'support@raodevstudios.in');
  assert.deepEqual(terms.more?.[0].action, { kind: 'url', url: 'https://raodevstudios.in/terms' });
});
