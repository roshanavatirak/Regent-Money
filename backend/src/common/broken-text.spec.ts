// Text that was saved with the wrong encoding shows up garbled (three odd characters where "₹" should be) in what
// people read (this reached production in sync.service.ts in v1.0.68). A run of non-ASCII characters
// that turns into different, valid UTF-8 when read back as Windows-1252 is such a mix-up; correct text
// never does (₹ and → aren't in Windows-1252, and é or — alone aren't valid UTF-8).
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

const BACKEND = join(__dirname, '..', '..');
const ROOTS = [join(BACKEND, 'src'), join(BACKEND, '..', 'src')];
const FILES = [join(BACKEND, 'release-notes.json')];
const TEXT_FILE = /\.(ts|tsx|js|json)$/;

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules') return [];
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : TEXT_FILE.test(name) ? [full] : [];
  });
}

// Windows-1252 bytes 0x80-0x9F, which differ from Latin-1
const CP1252_HIGH: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89,
  'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95,
  '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
};

/** The run read back as Windows-1252 bytes and decoded as UTF-8, or null when that isn't possible. */
export function asMisreadUtf8(run: string): string | null {
  const bytes: number[] = [];
  for (const ch of run) {
    const code = ch.codePointAt(0)!;
    if (code >= 0xa0 && code <= 0xff) bytes.push(code);
    else if (CP1252_HIGH[ch] !== undefined) bytes.push(CP1252_HIGH[ch]);
    else return null;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes));
  } catch {
    return null;
  }
}

describe('no broken (double-encoded) text', () => {
  it('finds the mix-up and leaves correct text alone', () => {
    expect(asMisreadUtf8(String.fromCharCode(0xe2, 0x201a, 0xb9))).toBe('₹');
    expect(asMisreadUtf8(String.fromCharCode(0xe2, 0x20ac, 0xa2).repeat(2))).toBe('••');
    expect(asMisreadUtf8(String.fromCharCode(0xe2, 0x2020, 0x2019))).toBe('→');
    for (const ok of ['₹', '→', '—', 'é', '’', 'हिंदी', '•']) expect(asMisreadUtf8(ok)).toBeNull();
  });

  it('backend and app source, and the release notes, contain none', () => {
    const files = [...ROOTS.flatMap(walk), ...FILES.filter((f) => existsSync(f))];
    expect(files.length).toBeGreaterThan(100);
    const found: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/[^\x00-\x7f]+/g)) {
        const fixed = asMisreadUtf8(m[0]);
        if (fixed !== null && fixed !== m[0]) {
          const line = text.slice(0, m.index).split('\n').length;
          found.push(`${file.slice(BACKEND.length - 'backend'.length)}:${line} "${m[0]}" should be "${fixed}"`);
        }
      }
    }
    expect(found).toEqual([]);
  });
});
