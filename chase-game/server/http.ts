/**
 * オンライン対戦のHTTPサーバー(node:http)。ゲームの中身は core/ にあり、ここは通信の出入口だけ。
 *
 *   GET  /api/events?t=トークン  … SSE。状態が変わるたびに、その人向けの ServerView を送る
 *   GET  /api/view?t=トークン    … 同じデータを1回だけ(SSEが使えないときの予備)
 *   POST /api/claim              … {seat,name} → {token,seat}
 *   POST /api/move               … {token,to,mode,double?,seq} → 204 / 409 / 400 / 403
 *   POST /api/admin/<操作>       … {token(管理用),...}。操作は setup start release reissue reset again botify
 *   それ以外の GET               … play/ の静的ファイル(index.html には <meta name="chase-online"> を足す)
 *
 * 秘密: 応答の本文は viewFor() の結果か、秘密に依存しない短い結果だけ。ログ出力はしない(main.ts だけが出す)。
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import type { Rng } from '../src/game/rng';
import type { SeatConfig } from '../src/game/types';
import { BotDriver, type Clock } from './core/botDriver';
import type { MoveResult } from './core/protocol';
import { GameHost } from './core/session';
import { HEARTBEAT_MS, SseHub } from './sse';

export interface AppOptions {
  /** 静的ファイルの置き場所(公開用にビルドした play/) */
  staticRoot: string;
  rng: Rng;
  newToken: () => string;
  clock?: Clock;
  heartbeatMs?: number;
  mapId?: string;
  seats?: SeatConfig[];
}

export interface App {
  server: Server;
  host: GameHost;
  hub: SseHub;
  /** 接続をすべて閉じ、タイマーを止めてサーバーを閉じる */
  close: () => Promise<void>;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

const COMMON_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
const BODY_LIMIT = 16 * 1024;
export const ONLINE_META = '<meta name="chase-online" content="1">';

const MOVE_STATUS: Record<MoveResult, number> = {
  ok: 204,
  'bad-token': 403,
  'not-playing': 409,
  'not-your-turn': 409,
  stale: 409,
  illegal: 400,
};

const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export function createApp(opts: AppOptions): App {
  const root = resolve(opts.staticRoot);
  let hub: SseHub;
  let driver: BotDriver;
  const host = new GameHost(
    {
      rng: opts.rng,
      newToken: opts.newToken,
      onChange: () => {
        hub?.broadcast();
        driver?.poke();
      },
    },
    { mapId: opts.mapId, seats: opts.seats },
  );
  hub = new SseHub(host, opts.heartbeatMs ?? HEARTBEAT_MS);
  driver = new BotDriver(host, opts.clock ?? realClock, opts.rng);

  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) send(res, 500, { error: 'server error' });
      else res.end();
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;
    const t = url.searchParams.get('t') ?? undefined;
    if (path.startsWith('/api/')) {
      if (req.method === 'GET' && path === '/api/events') return hub.open(req, res, t);
      if (req.method === 'GET' && path === '/api/view') return send(res, 200, host.viewFor(t));
      if (req.method !== 'POST') return send(res, 405, { error: 'method' });
      const body = await readJson(req);
      if (body === null) return send(res, 400, { error: 'bad json' });
      if (path === '/api/claim') {
        const r = host.claim(Number(body.seat), body.name);
        return r.ok ? send(res, 200, { token: r.token, seat: Number(body.seat) }) : send(res, 409, { error: r.error });
      }
      if (path === '/api/move') {
        const result = host.submitMove(typeof body.token === 'string' ? body.token : undefined, {
          to: body.to as number,
          mode: body.mode as never,
          double: body.double as boolean | undefined,
          seq: body.seq as number,
        });
        if (result === 'ok') return send(res, 204, null);
        return send(res, MOVE_STATUS[result], { result });
      }
      const m = /^\/api\/admin\/(setup|start|release|reissue|reset|again|botify)$/.exec(path);
      if (m) {
        if (body.token !== host.adminToken) return send(res, 403, { error: '管理者ではありません。' });
        const seat = Number(body.seat);
        const a = body.token;
        const r =
          m[1] === 'setup' ? host.configure(a, { mapId: body.mapId, seats: body.seats })
          : m[1] === 'start' ? host.start(a)
          : m[1] === 'release' ? host.release(a, seat)
          : m[1] === 'reissue' ? host.reissue(a, seat)
          : m[1] === 'reset' ? host.reset(a)
          : m[1] === 'again' ? host.again(a)
          : host.botify(a, seat);
        return send(res, r.ok ? 200 : 409, r);
      }
      return send(res, 404, { error: 'not found' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method' });
    return serveStatic(root, path, req, res);
  }

  return {
    server,
    host,
    hub,
    close: () =>
      new Promise<void>((done) => {
        driver.cancel();
        hub.close();
        server.closeAllConnections?.();
        server.close(() => done());
      }),
  };
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const headers: Record<string, string> = { ...COMMON_HEADERS, 'Cache-Control': 'no-store' };
  if (body === null) {
    res.writeHead(status, headers);
    res.end();
    return;
  }
  res.writeHead(status, { ...headers, 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

/** JSONの本文を読む(大きすぎる・壊れている・オブジェクトでない なら null) */
function readJson(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((done) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let failed = false;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > BODY_LIMIT) {
        failed = true;
        req.destroy();
        done(null);
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (failed) return;
      try {
        const v: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        done(v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
      } catch {
        done(null);
      }
    });
    req.on('error', () => done(null));
  });
}

/** play/ の中のファイルだけを返す(外を指す道はすべて 404) */
async function serveStatic(root: string, pathname: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  let rel: string;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return notFound(res);
  }
  if (rel.includes('\0') || rel.includes('\\')) return notFound(res);
  let file = resolve(root, '.' + rel);
  if (file !== root && !file.startsWith(root + sep)) return notFound(res);
  try {
    if ((await stat(file)).isDirectory()) file = resolve(file, 'index.html');
    const st = await stat(file);
    if (!st.isFile()) return notFound(res);
  } catch {
    return notFound(res);
  }
  const ext = extname(file).toLowerCase();
  let data: Buffer = await readFile(file);
  if (file === resolve(root, 'index.html')) {
    // オンライン対戦のサーバーから配っている印。画面はこれを見て、オンライン用の動きにする
    data = Buffer.from(data.toString('utf8').replace(/<\/head>/i, `  ${ONLINE_META}\n  </head>`), 'utf8');
  }
  res.writeHead(200, {
    ...COMMON_HEADERS,
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Content-Length': String(data.length),
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  res.end(req.method === 'HEAD' ? undefined : data);
}

function notFound(res: ServerResponse): void {
  send(res, 404, { error: 'not found' });
}
