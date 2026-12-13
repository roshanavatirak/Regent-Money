import { BadRequestException } from '@nestjs/common';
import { ageFromDob, cleanLanguage, cleanVersion, MINIMUM_AGE, NOTICE_LANGUAGES } from './legal-versions';
import { eventFor, normalisePath } from './security-log';
import { cleanContact, cleanKind, cleanText, maskPhone } from './privacy-rules';
import { ConsentService } from './consent.service';

describe('legal versions', () => {
  it('reads ages from DD/MM/YYYY', () => {
    const now = new Date(Date.UTC(2026, 11, 5));
    expect(ageFromDob('05/12/2008', now)).toBe(18);
    expect(ageFromDob('06/12/2008', now)).toBe(17);
    expect(ageFromDob('31/02/2000', now)).toBeNull();
    expect(ageFromDob('01/01/2030', now)).toBeNull();
    expect(ageFromDob('not a date', now)).toBeNull();
    expect(MINIMUM_AGE).toBe(18);
  });

  it('accepts English and the 22 Eighth Schedule languages only', () => {
    expect(NOTICE_LANGUAGES).toHaveLength(23);
    expect(cleanLanguage('hi')).toBe('hi');
    expect(cleanLanguage(' EN ')).toBe('en');
    expect(cleanLanguage('fr')).toBeNull();
    expect(cleanLanguage(5)).toBeNull();
  });

  it('accepts only plain version numbers', () => {
    expect(cleanVersion('2.4')).toBe('2.4');
    expect(cleanVersion(' 2.8 ')).toBe('2.8');
    expect(cleanVersion('2.4; drop')).toBeNull();
    expect(cleanVersion(2.4)).toBeNull();
  });
});

describe('security log routes', () => {
  it('names sign-in and privacy events, ignoring prefixes and queries', () => {
    expect(normalisePath('/api/v1/auth/login?x=1')).toBe('api/v1/auth/login');
    expect(eventFor('POST', '/api/v1/auth/login')).toBe('login');
    expect(eventFor('PATCH', '/auth/accept-terms')).toBe('consent_given');
    expect(eventFor('PUT', '/privacy/nominee')).toBe('nominee_set');
    expect(eventFor('PATCH', '/admin/privacy/requests/abc')).toBe('admin_rights_request_update');
    expect(eventFor('POST', '/admin/users/1/ban')).toBe('admin_action');
    expect(eventFor('POST', '/api/v1/mail/connections')).toBe('mailbox_connected');
    expect(eventFor('PATCH', '/mail/connections/mbx_1')).toBe('mailbox_changed');
    expect(eventFor('DELETE', '/mail/connections/mbx_1')).toBe('mailbox_disconnected');
    expect(eventFor('POST', '/mail/ingest')).toBeNull();
    expect(eventFor('GET', '/admin/users')).toBeNull();
    expect(eventFor('GET', '/sync/pull')).toBeNull();
  });
});

describe('consent input', () => {
  const svc = new ConsentService({} as any);

  it('requires the 18+ confirmation from new apps', () => {
    expect(() => svc.clean({ termsVersion: '2.4', privacyVersion: '2.8' })).toThrow(BadRequestException);
    expect(() => svc.clean({ ageConfirmed: false })).toThrow(BadRequestException);
    const ok = svc.clean({ termsVersion: '2.4', privacyVersion: '2.8', ageConfirmed: true, appVersion: '1.0.70', language: 'hi' });
    expect(ok).toMatchObject({ termsVersion: '2.4', privacyVersion: '2.8', ageConfirmed: true, language: 'hi', versioned: true });
  });

  it('still lets older apps through, marked as unversioned', () => {
    expect(svc.clean({})).toMatchObject({ versioned: false, ageConfirmed: false });
    expect(svc.clean(undefined)).toMatchObject({ versioned: false });
  });
});

describe('privacy request rules', () => {
  it('cleans kinds, text and contacts', () => {
    expect(cleanKind('erasure')).toBe('erasure');
    expect(cleanKind('drop table')).toBeNull();
    expect(cleanText('  hi\u0000 there ', 100)).toBe('hi there');
    expect(cleanText('   ', 100)).toBeNull();
    expect(cleanText('abcdef', 3)).toBe('abc');
    expect(cleanContact('a@b.co')).toBe('a@b.co');
    expect(cleanContact('+91 98765 43210')).toBe('+91 98765 43210');
    expect(cleanContact('hello')).toBeNull();
    expect(maskPhone('98765 43210')).toBe('•••••• 3210');
    expect(maskPhone(null)).toBeNull();
  });
});
