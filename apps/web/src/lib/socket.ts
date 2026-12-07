import type { ServerMessage } from '@labpulse/shared';
import { getPublicConfig } from './config';

export type SocketStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

export interface LiveSocketOptions {
  path: string;
  /** Sent first on every (re)connect. */
  hello?: () => unknown;
  onMessage: (msg: ServerMessage) => void;
  onStatus?: (status: SocketStatus) => void;
  /** Close codes that mean "stop trying" (auth failures). */
  fatalCodes?: number[];
  onFatal?: (code: number) => void;
}

const PING_EVERY_MS = 20_000;

/**
 * WebSocket with automatic reconnect and backoff.
 *
 * Some hosts (Vercel) close every connection after a few minutes. When the server
 * says so (wsRotateMs), this opens a fresh connection shortly before that happens
 * and switches over once the fresh one has received its first message, so the
 * page never shows "Reconnecting…".
 */
export class LiveSocket {
  private ws: WebSocket | null = null;
  private incoming: WebSocket | null = null;
  private attempts = 0;
  private stopped = false;
  private retryTimer: number | null = null;
  private rotateTimer: number | null = null;
  private pingTimer: number | null = null;

  constructor(private opts: LiveSocketOptions) {
    this.connect();
    this.pingTimer = window.setInterval(() => this.send({ t: 'ping' }), PING_EVERY_MS);
  }

  private url() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}${this.opts.path}`;
  }

  private deliver(e: MessageEvent) {
    try {
      this.opts.onMessage(JSON.parse(String(e.data)) as ServerMessage);
    } catch (err) {
      console.error('Bad message', err);
    }
  }

  private connect() {
    if (this.stopped) return;
    this.opts.onStatus?.(this.attempts === 0 ? 'connecting' : 'reconnecting');
    const ws = new WebSocket(this.url());
    this.ws = ws;
    ws.onopen = () => {
      this.attempts = 0;
      const hello = this.opts.hello?.();
      if (hello) ws.send(JSON.stringify(hello));
      this.opts.onStatus?.('open');
      this.scheduleRotation();
    };
    ws.onmessage = (e) => this.deliver(e);
    ws.onclose = (e) => this.handleClose(ws, e);
  }

  private handleClose(ws: WebSocket, e: CloseEvent) {
    if (this.ws !== ws) return;
    this.ws = null;
    this.clearRotation();
    if (this.stopped) return;
    if (this.opts.fatalCodes?.includes(e.code)) {
      this.stopped = true;
      this.opts.onStatus?.('closed');
      this.opts.onFatal?.(e.code);
      return;
    }
    // If a fresh connection is already on its way, let it take over.
    if (this.incoming) return;
    this.attempts++;
    this.opts.onStatus?.('reconnecting');
    const delay = Math.min(10_000, 500 * 2 ** Math.min(this.attempts, 5)) * (0.75 + Math.random() * 0.5);
    this.retryTimer = window.setTimeout(() => this.connect(), delay);
  }

  private clearRotation() {
    if (this.rotateTimer) window.clearTimeout(this.rotateTimer);
    this.rotateTimer = null;
  }

  private scheduleRotation() {
    this.clearRotation();
    void getPublicConfig().then((cfg) => {
      if (!cfg.wsRotateMs || this.stopped || !this.ws) return;
      // Spread reconnects out so a whole class doesn't reconnect in the same second.
      const wait = cfg.wsRotateMs * (0.85 + Math.random() * 0.15);
      this.clearRotation();
      this.rotateTimer = window.setTimeout(() => this.rotate(), wait);
    });
  }

  /** Open a replacement connection; switch to it once it has said something. */
  private rotate() {
    if (this.stopped || this.incoming) return;
    const fresh = new WebSocket(this.url());
    this.incoming = fresh;
    fresh.onopen = () => {
      const hello = this.opts.hello?.();
      if (hello) fresh.send(JSON.stringify(hello));
    };
    fresh.onmessage = (e) => {
      if (this.incoming === fresh) {
        // Switch over: the old connection goes quiet and closes.
        const old = this.ws;
        this.incoming = null;
        this.ws = fresh;
        if (old) {
          old.onmessage = null;
          old.onclose = null;
          old.close(1000, 'rotated');
        }
        fresh.onclose = (ev) => this.handleClose(fresh, ev);
        this.attempts = 0;
        this.opts.onStatus?.('open');
        this.scheduleRotation();
      }
      this.deliver(e);
    };
    fresh.onclose = () => {
      if (this.incoming !== fresh) return;
      this.incoming = null;
      // Rotation failed. If the old connection is already gone, reconnect normally.
      if (!this.ws && !this.stopped) {
        this.attempts++;
        this.opts.onStatus?.('reconnecting');
        this.retryTimer = window.setTimeout(() => this.connect(), 1000);
      } else {
        this.scheduleRotation();
      }
    };
  }

  get isOpen() {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  send(msg: unknown): boolean {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }

  close() {
    this.stopped = true;
    if (this.retryTimer) window.clearTimeout(this.retryTimer);
    if (this.pingTimer) window.clearInterval(this.pingTimer);
    this.clearRotation();
    for (const s of [this.ws, this.incoming]) {
      if (!s) continue;
      s.onclose = null;
      s.onmessage = null;
      s.close();
    }
    this.ws = null;
    this.incoming = null;
  }
}
