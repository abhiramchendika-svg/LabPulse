import { api } from './api';

export interface PublicConfig {
  publicUrl: string | null;
  signupRequiresCode: boolean;
  pyodideUrl: string | null;
  /** When set, sockets reconnect quietly this often (hosts that cut long connections, like Vercel). */
  wsRotateMs: number | null;
}

const FALLBACK: PublicConfig = { publicUrl: null, signupRequiresCode: false, pyodideUrl: null, wsRotateMs: null };
let cached: Promise<PublicConfig> | null = null;

/** Server settings the browser needs. Fetched once per page load. */
export function getPublicConfig(): Promise<PublicConfig> {
  cached ??= api<Partial<PublicConfig>>('GET', '/api/config')
    .then((c) => ({ ...FALLBACK, ...c }))
    .catch(() => {
      cached = null; // try again next time
      return FALLBACK;
    });
  return cached;
}
