/**
 * Second line of defence for bank email rows (the phone already cleans every field, see
 * src/services/mail/emailPrivacy.ts): who the payment was with, with email addresses, web links,
 * phone numbers and any run of 5+ digits (OTPs, card and account numbers) taken out.
 * Kept identical to cleanMerchant on the phone.
 */
export function cleanEmailMerchant(raw: string | null | undefined): string {
  return String(raw || '')
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, ' ')
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, ' ')
    .replace(/(?:\+?91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b/g, ' ')
    .replace(/[x*]*\d[\d\s-]{4,}\d/gi, (m) =>
      m.replace(/\D/g, '').length >= 5 ? ' ' : m,
    )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .trim();
}
