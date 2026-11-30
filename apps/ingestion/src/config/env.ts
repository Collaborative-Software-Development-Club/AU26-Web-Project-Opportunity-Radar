import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';

// Load the repository-root .env; values already in the environment win.
config({ path: fileURLToPath(new URL('../../../../.env', import.meta.url)), quiet: true });

export function requireDatabaseUrl(): string {
  const value = process.env.DATABASE_URL?.trim();
  if (!value) {
    throw new Error('DATABASE_URL is required. Set it in the repository-root .env or hosting environment.');
  }
  return value;
}

// The USAJOBS key and the email address it was issued to, which the API wants as the User-Agent.
export function usajobsCredentials(): { apiKey: string; userAgent: string } {
  const apiKey = process.env.USAJOBS_API_KEY?.trim() ?? '';
  const userAgent = process.env.USAJOBS_USER_AGENT?.trim() ?? '';
  const missing = [apiKey ? '' : 'USAJOBS_API_KEY', userAgent ? '' : 'USAJOBS_USER_AGENT'].filter(Boolean);
  if (missing.length) {
    throw new Error(`${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} required for usajobs. Set the API key and the email address it was issued to in the repository-root .env.`);
  }
  return { apiKey, userAgent };
}

export function grantsGovKeywords(override?: string): string[] {
  const value = override ?? process.env.GRANTS_GOV_KEYWORDS ?? '';
  return [...new Set(value.split(',').map(keyword => keyword.trim()).filter(Boolean))];
}
