// src/features/scanPay/upiQr.ts
//
// Scan & pay: reads a UPI QR ("upi://pay?pa=...&pn=...&am=...") and builds the link handed to the
// UPI app. The QR is untrusted text from the camera, so only a well-formed UPI payment link is
// accepted, and the merchant's own fields (mc, tr, sign...) go to the UPI app unchanged.

export interface UpiPayee {
  /** The UPI ID paid, e.g. "sharmastore@okaxis". */
  vpa: string;
  /** The name the QR gives, else the part of the UPI ID before "@". */
  name: string;
  /** A shop's QR (it has a merchant code), not a person's. */
  merchant: boolean;
  /** The QR fixes the amount (a bill or order QR): it can't be changed. */
  fixedAmount: number | null;
  /** The QR's own note, if any. */
  note: string;
  /** Every field of the QR in order, values decoded. */
  params: [string, string][];
}

const VPA = /^[a-z0-9][a-z0-9._-]{1,255}@[a-z][a-z0-9.-]{1,63}$/i;
const MAX_AMOUNT = 1_00_00_000;

const decode = (s: string): string => {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
};

/** The amount a QR or the keypad gives, or null when it isn't a real one. */
export function cleanAmount(value: string | number | null | undefined): number | null {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(/,/g, '').trim());
  if (!Number.isFinite(n) || n <= 0 || n > MAX_AMOUNT) return null;
  return Math.round(n * 100) / 100;
}

/** Shown in place of a missing name: "sharma.store" from "sharma.store@okaxis". */
const nameFromVpa = (vpa: string) => vpa.split('@')[0];

/** A UPI payment QR, or null for anything else (a website, a Wi-Fi code, a broken QR). */
export function parseUpiQr(text: string | null | undefined): UpiPayee | null {
  const raw = (text || '').trim();
  const m = /^upi:\/\/pay\?(.*)$/i.exec(raw);
  if (!m) return null;
  const params: [string, string][] = [];
  for (const part of m[1].split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const key = (eq < 0 ? part : part.slice(0, eq)).trim();
    if (!key) continue;
    params.push([key, eq < 0 ? '' : decode(part.slice(eq + 1)).trim()]);
  }
  const get = (k: string) => params.find(([key]) => key.toLowerCase() === k)?.[1] ?? '';

  const vpa = get('pa');
  if (!VPA.test(vpa)) return null;
  const cu = get('cu');
  if (cu && cu.toUpperCase() !== 'INR') return null;

  const name = get('pn').replace(/\s+/g, ' ').trim().slice(0, 80);
  const mc = get('mc');
  return {
    vpa: vpa.toLowerCase(),
    name: name || nameFromVpa(vpa),
    merchant: !!mc && mc !== '0000',
    fixedAmount: get('am') ? cleanAmount(get('am')) : null,
    note: get('tn').slice(0, 80),
    params,
  };
}

/** A payee typed by hand ("Pay a UPI ID"). */
export function payeeFromVpa(vpa: string, name?: string): UpiPayee | null {
  const id = vpa.trim().toLowerCase();
  if (!VPA.test(id)) return null;
  return { vpa: id, name: (name || '').trim() || nameFromVpa(id), merchant: false, fixedAmount: null, note: '', params: [['pa', id]] };
}

export const isUpiId = (s: string) => VPA.test(s.trim());

const enc = (s: string) => encodeURIComponent(s).replace(/%20/g, '+');

/**
 * The link the UPI app opens. Keeps the QR's fields as they are; adds the amount (unless the QR
 * fixed it), INR, and the note when the QR had none.
 */
export function buildPayUri(payee: UpiPayee, amount: number, note?: string): string {
  const out = payee.params.filter(([k]) => !['am', 'cu'].includes(k.toLowerCase()) || (k.toLowerCase() === 'am' && payee.fixedAmount != null));
  if (!out.some(([k]) => k.toLowerCase() === 'pn')) out.push(['pn', payee.name]);
  if (payee.fixedAmount == null) out.push(['am', amount.toFixed(2)]);
  out.push(['cu', 'INR']);
  const tn = (note || '').trim().slice(0, 50);
  if (tn && !out.some(([k]) => k.toLowerCase() === 'tn')) out.push(['tn', tn]);
  return `upi://pay?${out.map(([k, v]) => `${k}=${enc(v)}`).join('&')}`;
}

/** Two letters for the payee's badge: "SG" for "Sharma General Store". */
export function initials(name: string): string {
  const words = name.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  if (words.length === 0) return '₹';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}
