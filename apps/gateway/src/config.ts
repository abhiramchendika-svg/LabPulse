import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');

export interface Config {
  port: number;
  host: string;
  databaseUrl: string;
  /** Empty: use an in-process bus (single server only). */
  redisUrl: string;
  exercisesDir: string;
  /** Built web app to serve; empty to disable. */
  webDist: string;
  cookieSecure: boolean;
  logLevel: string;
  /** Address students type to reach LabPulse, e.g. http://192.168.1.20:8080. Shown on the join screen. */
  publicUrl: string;
  /** If set, creating an instructor account requires this invite code. */
  signupCode: string;
  /** Optional CDN for the Python runtime (saves ~12 MB of server bandwidth per student). */
  pyodideUrl: string;
  /** Browsers reconnect quietly this often; set below the host's connection limit (Vercel: 300 s). 0 = never. */
  wsRotateMs: number;
  /** Max Postgres connections per server instance. */
  dbPoolSize: number;
  /** Trust X-Forwarded-* headers. Only safe behind a proxy (Vercel, Render, Caddy) that sets them. */
  trustProxy: boolean;
  /** Joining a room is refused once it has this many students. */
  maxStudentsPerRoom: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT ?? 8080),
    host: env.HOST ?? '0.0.0.0',
    // Vercel's Neon integration provides a pooled DATABASE_URL and a direct DATABASE_URL_UNPOOLED.
    // Migrations take a session lock, so the direct one is preferred.
    databaseUrl: env.DATABASE_URL_UNPOOLED || env.DATABASE_URL || 'postgres://labpulse:labpulse@localhost:5432/labpulse',
    // Vercel's Redis integrations name it REDIS_URL or KV_URL.
    redisUrl: env.REDIS_URL || env.KV_URL || '',
    exercisesDir: env.EXERCISES_DIR ?? path.join(repoRoot, 'exercises'),
    webDist: env.WEB_DIST ?? path.join(repoRoot, 'apps/web/dist'),
    // Hosted platforms always serve over HTTPS; elsewhere it's opt-in (lab LANs are plain HTTP).
    cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : !!(env.VERCEL || env.RENDER),
    logLevel: env.LOG_LEVEL ?? 'warn',
    publicUrl: (env.PUBLIC_URL ?? '').trim().replace(/\/+$/, ''),
    signupCode: (env.INSTRUCTOR_SIGNUP_CODE ?? '').trim(),
    pyodideUrl: (env.PYODIDE_URL ?? '').trim(),
    wsRotateMs: Math.max(0, Number(env.WS_ROTATE_SECONDS ?? (env.VERCEL ? 240 : 0)) || 0) * 1000,
    dbPoolSize: Math.max(1, Number(env.DB_POOL_SIZE ?? (env.VERCEL ? 5 : 20)) || 20),
    trustProxy: env.TRUST_PROXY ? env.TRUST_PROXY === 'true' : !!(env.VERCEL || env.RENDER),
    maxStudentsPerRoom: Math.max(1, Number(env.MAX_STUDENTS_PER_ROOM ?? 500) || 500),
  };
}
