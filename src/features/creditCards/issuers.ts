// The banks that issue most credit cards in India: the name saved with a card, the short name
// shown on it, and its colour. Pure data, so creditCardLogic (tested without React Native) can use it.

export interface Issuer {
  name: string;
  short: string;
  color: string;
}

export const ISSUERS: Issuer[] = [
  { name: 'HDFC Bank', short: 'HDFC', color: '#004C8F' },
  { name: 'State Bank of India', short: 'SBI Card', color: '#1F4E9D' },
  { name: 'ICICI Bank', short: 'ICICI', color: '#9E1B32' },
  { name: 'Axis Bank', short: 'Axis', color: '#861F41' },
  { name: 'American Express', short: 'Amex', color: '#1F5FA8' },
  { name: 'Kotak Mahindra Bank', short: 'Kotak', color: '#C8102E' },
  { name: 'IDFC FIRST Bank', short: 'IDFC First', color: '#9C1D26' },
  { name: 'AU Small Finance Bank', short: 'AU Bank', color: '#B4501C' },
  { name: 'RBL Bank', short: 'RBL', color: '#21409A' },
  { name: 'IndusInd Bank', short: 'IndusInd', color: '#7A1C38' },
  { name: 'HSBC', short: 'HSBC', color: '#B00010' },
  { name: 'Standard Chartered', short: 'StanChart', color: '#006A9E' },
  { name: 'Yes Bank', short: 'Yes Bank', color: '#00518F' },
  { name: 'Federal Bank', short: 'Federal', color: '#A86E00' },
  { name: 'Bank of Baroda', short: 'BOB', color: '#B54708' },
];

export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const issuerFor = (bankName: string): Issuer | undefined => ISSUERS.find((i) => sameName(i.name, bankName));

/** "HDFC" for HDFC Bank; any other bank by its name without a trailing "Bank" ("Slice", "OneCard"). */
export const shortFor = (bankName: string): string =>
  issuerFor(bankName)?.short ?? bankName.trim().replace(/\s+bank$/i, '').trim();
