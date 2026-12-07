/**
 * Entry point for Vercel Functions.
 *
 * Vercel runs the exported Node http.Server. Fastify is attached to an inner server
 * that never listens: the outer server forwards each request and WebSocket upgrade
 * to it once startup (database migration, Redis) has finished. If startup fails,
 * requests get a 503 and the next request tries again.
 */
import http from 'node:http';
import type { Duplex } from 'node:stream';
import { loadConfig } from './config.js';
import { createDb, migrate } from './db.js';
import { MemoryBus, RedisBus, type Bus } from './bus.js';
import { Repo } from './repo.js';
import { buildServer } from './server.js';

/** vercel.json rewrites send /api/* and /ws/* here as ?__lp=<original path>; put the original back. */
export function restoreOriginalUrl(req: http.IncomingMessage) {
  const raw = req.url ?? '/';
  const q = raw.indexOf('?');
  if (q === -1) return;
  const params = new URLSearchParams(raw.slice(q + 1));
  const original = params.get('__lp');
  if (!original || !original.startsWith('/')) return;
  params.delete('__lp');
  params.delete('path'); // Vercel also passes the matched segment as ?path=
  const rest = params.toString();
  req.url = rest ? `${original}?${rest}` : original;
}

export function createVercelServer(): http.Server {
  const inner = new http.Server();
  let starting: Promise<void> | null = null;

  const start = () => {
    starting ??= (async () => {
      const config = loadConfig();
      config.webDist = ''; // Vercel's CDN serves the web app
      const db = createDb(config.databaseUrl, config.dbPoolSize);
      try {
        await migrate(db);
        let bus: Bus;
        if (config.redisUrl) {
          const redis = new RedisBus(config.redisUrl);
          await redis.ready();
          bus = redis;
        } else {
          console.warn('REDIS_URL is not set: live updates only reach people on the same server instance.');
          bus = new MemoryBus();
        }
        const app = await buildServer({
          config,
          repo: new Repo(db),
          bus,
          serverFactory: (handler) => {
            inner.on('request', handler);
            return inner;
          },
        });
        await app.ready();
      } catch (err) {
        await db.end().catch(() => {});
        throw err;
      }
    })().catch((err) => {
      starting = null; // retry on the next request
      console.error('LabPulse failed to start:', err);
      throw err;
    });
    return starting;
  };

  const outer = http.createServer((req, res) => {
    restoreOriginalUrl(req);
    start().then(
      () => inner.emit('request', req, res),
      () => {
        res.statusCode = 503;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ error: 'LabPulse is starting or cannot reach its database. Try again in a moment.' }));
      },
    );
  });

  outer.on('upgrade', (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    restoreOriginalUrl(req);
    start().then(
      () => inner.emit('upgrade', req, socket, head),
      () => socket.destroy(),
    );
  });

  // Start warming up as soon as the instance loads.
  void start().catch(() => {});
  return outer;
}
