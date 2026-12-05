// Statement passwords (often a date of birth or PAN) open a PDF once, in memory, and are never
// stored: the privacy policy promises it. Older versions kept them in plain text in
// core.bank_profiles.statement_password; SyncService wipes those on startup and migration
// 1730000019000 drops the column. Nothing may read or write it again.
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, sep } from 'path';
import { getMetadataArgsStorage } from 'typeorm';
import { BankProfile } from './entities/bank-profile.entity';

const SRC = join(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === 'migrations' ? [] : sourceFiles(full);
    return name.endsWith('.ts') && !name.endsWith('.spec.ts') ? [full] : [];
  });
}

describe('statement passwords are never stored', () => {
  it('the bank profile has no statement password column', () => {
    const columns = getMetadataArgsStorage()
      .columns.filter((c) => c.target === BankProfile)
      .map((c) => String(c.options.name ?? c.propertyName));
    expect(columns.length).toBeGreaterThan(5);
    expect(columns).not.toContain('statement_password');
    expect(columns).not.toContain('statementPassword');
  });

  it('no code uses the column except the startup wipe', () => {
    const uses: string[] = [];
    for (const file of sourceFiles(SRC)) {
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/statement_?password/i.test(line)) uses.push(`${file.slice(SRC.length + 1)}:${i + 1}: ${line.trim()}`);
        });
    }
    // The wipe checks the column exists, then clears it; nothing else may mention it.
    expect(uses.every((u) => u.startsWith(`sync${sep}sync.service.ts`))).toBe(true);
    expect(uses.some((u) => u.includes('SET statement_password = NULL WHERE statement_password IS NOT NULL'))).toBe(true);
    expect(uses.some((u) => /ADD COLUMN/i.test(u))).toBe(false);
  });
});
