// Settings the server cannot run correctly without. Checked once at boot, in every
// environment: a missing or too-short value stops the process with a clear message instead of
// starting a server that answers wrongly (30 Nov: a server without FIELD_MASTER_KEY sent every
// user's spending as ₹0).

import * as path from 'path';

/** The backend's own .env, found by path so the folder the server is started from doesn't matter. */
export const BACKEND_ENV_FILE = path.resolve(__dirname, '..', '..', '.env');

interface Rule {
  key: string;
  /** Minimum length after trimming. */
  min: number;
  why: string;
}

const REQUIRED: Rule[] = [
  { key: 'DATABASE_URL', min: 10, why: 'the database connection' },
  { key: 'JWT_SECRET', min: 32, why: 'signing sign-in tokens' },
  { key: 'FIELD_MASTER_KEY', min: 32, why: 'unlocking every user\'s encryption key (without it no amount can be read)' },
];

/** Problems with the given settings, one line each; empty when everything required is there. */
export function envProblems(config: Record<string, unknown>): string[] {
  const problems: string[] = [];
  for (const rule of REQUIRED) {
    const value = typeof config[rule.key] === 'string' ? (config[rule.key] as string).trim() : '';
    if (!value) problems.push(`${rule.key} is not set (needed for ${rule.why}).`);
    else if (value.length < rule.min) problems.push(`${rule.key} is shorter than ${rule.min} characters.`);
  }
  return problems;
}

/** ConfigModule `validate` hook: throws (and so stops the boot) when anything required is missing. */
export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  const problems = envProblems(config);
  if (problems.length > 0) {
    throw new Error(
      `FATAL: refusing to start, required settings are missing.\n  - ${problems.join('\n  - ')}\n` +
        `Looked for a .env file at ${BACKEND_ENV_FILE} and in the environment.`,
    );
  }
  return config;
}
