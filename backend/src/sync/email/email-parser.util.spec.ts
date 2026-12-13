import { readFileSync } from 'fs';
import { join } from 'path';
import { dkimPassDomains, emailIdOf, parseEmail } from './email-parser.util';
import {
  emailDomainOf,
  emailSendersManifest,
  EMAIL_SENDERS,
  isAuthenticatedSender,
  resolveEmailSender,
} from './email-senders';

// Shared with the phone (src/services/emailParser.test.ts)
const { cases } = JSON.parse(
  readFileSync(join(__dirname, '../../../../src/services/__fixtures__/email-cases.json'), 'utf8'),
);

const ms = (local: string) => new Date(local).getTime();

describe('parseEmail (server copy)', () => {
  it.each(cases.map((c: any) => [c.name, c]))('%s', (_name, c: any) => {
    const parsed = parseEmail({
      bankName: c.bankName,
      smsSender: c.smsSender,
      senderDomain: c.senderDomain,
      messageId: c.messageId,
      receivedAt: ms(c.receivedAt),
      html: c.html,
      text: c.text,
    });
    if (c.expected === null) {
      expect(parsed).toBeNull();
      return;
    }
    expect(parsed).not.toBeNull();
    for (const [key, want] of Object.entries(c.expected)) {
      expect([key, (parsed as any)[key]]).toEqual([key, key === 'timestamp' ? ms(want as string) : want]);
    }
    expect(parsed!.emailId).toMatch(/^mail_[0-9a-f]{16}$/);
    expect(parsed!.templateKey).toMatch(/^tpl_[0-9a-f]{8}$/);
  });

  it('gives the same email id as the phone for the same Message-ID', () => {
    expect(emailIdOf('<ABC@bank.com>')).toBe(emailIdOf('abc@bank.com'));
  });
});

describe('email senders', () => {
  it('finds the bank by address or domain, subdomains included', () => {
    expect(resolveEmailSender('HDFC Bank <alerts@hdfcbank.net>')?.bankName).toBe('HDFC');
    expect(resolveEmailSender('donotreply@alerts.sbi.co.in')?.bankName).toBe('SBI');
    expect(resolveEmailSender('kotak.bank.in')?.bankName).toBe('Kotak');
  });

  it('never matches look-alike domains', () => {
    expect(resolveEmailSender('alerts@hdfcbank.net.evil.com')).toBeNull();
    expect(resolveEmailSender('alerts@myhdfcbank.net')).toBeNull();
    expect(resolveEmailSender('friend@gmail.com')).toBeNull();
    expect(resolveEmailSender('')).toBeNull();
  });

  it('needs a DKIM pass for the same bank', () => {
    const hdfc = resolveEmailSender('alerts@hdfcbank.net')!;
    expect(isAuthenticatedSender(hdfc, dkimPassDomains(['mx.google.com; dkim=pass header.i=@hdfcbank.net']))).toBe(true);
    expect(isAuthenticatedSender(hdfc, dkimPassDomains(['mx.google.com; dkim=pass header.d=kotak.com']))).toBe(false);
    expect(isAuthenticatedSender(hdfc, dkimPassDomains(['mx.google.com; dkim=fail header.d=hdfcbank.net']))).toBe(false);
    // A later header can be written by the sender: not trusted
    expect(isAuthenticatedSender(hdfc, dkimPassDomains(['mx.google.com; dkim=none', 'dkim=pass header.d=hdfcbank.net']))).toBe(false);
  });

  it('reads the domain of an address', () => {
    expect(emailDomainOf('"Alerts" <Alerts@HDFCBank.net>')).toBe('hdfcbank.net');
    expect(emailDomainOf('not an address')).toBe('');
  });

  it('lists every bank once, with bank names the SMS side uses', () => {
    const names = EMAIL_SENDERS.map((s) => s.bankName);
    expect(new Set(names).size).toBe(names.length);
    expect(emailSendersManifest().senders).toHaveLength(EMAIL_SENDERS.length);
  });
});
