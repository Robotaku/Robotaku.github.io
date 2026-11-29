/**
 * SSE(Server-Sent Events)の接続の一覧。状態が変わるたびに、接続ごとに「その人に送ってよいデータ」を作って送る。
 *
 * ・送るデータは必ず host.viewFor(その接続のトークン) で作る。全員に同じ文字列を配ったりしない。
 * ・20秒ごとにコメント行(": hb")を送り、途中の機器に接続を切られないようにする。
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { GameHost } from './core/session';

interface Conn {
  res: ServerResponse;
  token: string | undefined;
}

export const HEARTBEAT_MS = 20_000;

export class SseHub {
  private readonly conns = new Set<Conn>();
  private heartbeat: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly host: GameHost,
    private readonly heartbeatMs = HEARTBEAT_MS,
  ) {}

  /** 接続の数(テスト用) */
  get size(): number {
    return this.conns.size;
  }

  open(req: IncomingMessage, res: ServerResponse, token: string | undefined): void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    res.write('retry: 3000\n\n');
    const conn: Conn = { res, token };
    this.conns.add(conn);
    const close = () => {
      if (!this.conns.delete(conn)) return;
      this.host.connectionClosed(token);
      if (this.conns.size === 0) this.stopHeartbeat();
    };
    req.on('close', close);
    res.on('error', close);
    this.startHeartbeat();
    this.host.connectionOpened(token); // 接続中の印が変われば、全員に送り直される
    this.send(conn); // 最初の1通(上で送られていても、同じ内容をもう一度送るだけ)
  }

  /** 全接続に、それぞれの人向けのデータを送る */
  broadcast(): void {
    for (const c of this.conns) this.send(c);
  }

  /** すべての接続を閉じる */
  close(): void {
    this.stopHeartbeat();
    for (const c of [...this.conns]) {
      this.conns.delete(c);
      c.res.end();
    }
  }

  private send(c: Conn): void {
    c.res.write(`data: ${JSON.stringify(this.host.viewFor(c.token))}\n\n`);
  }

  private startHeartbeat(): void {
    if (this.heartbeat) return;
    this.heartbeat = setInterval(() => {
      for (const c of this.conns) c.res.write(': hb\n\n');
    }, this.heartbeatMs);
    this.heartbeat.unref?.();
  }

  private stopHeartbeat(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
  }
}
