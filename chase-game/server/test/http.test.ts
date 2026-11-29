/**
 * サーバーを実際に起動して確かめる結合テスト(npm run test:server)。
 *
 *  ・席に参加し、SSE を fetch で読みながら、手を POST して対戦を進める
 *  ・追跡者の SSE には、逃走者の位置・秘密が一度も入らない
 *  ・静的ファイルは play/ の外を読めない(パスの「..」)
 */
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mulberry32 } from '../../src/game/rng';
import type { ServerView } from '../core/protocol';
import { type App, ONLINE_META, createApp } from '../http';

const here = dirname(fileURLToPath(import.meta.url));
const playDir = resolve(here, '../../play');

let app: App;
let base = '';
let port = 0;
const aborts: AbortController[] = [];

beforeAll(async () => {
  let n = 0;
  app = createApp({
    staticRoot: playDir,
    rng: mulberry32(11),
    newToken: () => `tok${++n}x`,
    heartbeatMs: 50,
    seats: [
      { name: 'A', isBot: false, role: 'chaser', difficulty: 'normal' },
      { name: 'F', isBot: false, role: 'fugitive', difficulty: 'normal' },
    ],
  });
  await new Promise<void>((done) => app.server.listen(0, '127.0.0.1', () => done()));
  port = (app.server.address() as AddressInfo).port;
  base = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  for (const a of aborts) a.abort();
  await app.close();
});

/** SSE を読み続け、届いた文字列をためる */
async function openSse(token: string | undefined) {
  const ac = new AbortController();
  aborts.push(ac);
  const res = await fetch(`${base}/api/events${token ? `?t=${token}` : ''}`, { signal: ac.signal });
  const state = { raw: '', res };
  void (async () => {
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        state.raw += dec.decode(value, { stream: true });
      }
    } catch {
      // 中断
    }
  })();
  return {
    res,
    get raw() {
      return state.raw;
    },
    messages: (): ServerView[] =>
      state.raw
        .split('\n\n')
        .filter((b) => b.startsWith('data: '))
        .map((b) => JSON.parse(b.slice(6)) as ServerView),
  };
}

const post = (path: string, body: unknown) => fetch(`${base}${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const view = async (t?: string): Promise<ServerView> => (await fetch(`${base}/api/view${t ? `?t=${t}` : ''}`)).json() as Promise<ServerView>;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** URL を正規化しない生のパスで GET する(fetch は「..」を消してしまうため) */
function rawGet(path: string): Promise<number> {
  return new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port, path, method: 'GET' }, (res) => {
      res.resume();
      done(res.statusCode ?? 0);
    });
    req.on('error', fail);
    req.end();
  });
}

describe('オンライン対戦サーバー', () => {
  it('参加・開始・手の送信を行い、追跡者のSSEには逃走者の秘密が一度も入らない', async () => {
    const lobby = await view();
    expect(lobby.phase).toBe('lobby');
    expect(lobby.game).toBeNull();

    const ca = await post('/api/claim', { seat: 0, name: 'あ' });
    expect(ca.status).toBe(200);
    const { token: chaser } = (await ca.json()) as { token: string };
    const cf = await post('/api/claim', { seat: 1, name: 'ふ' });
    const { token: fugitive } = (await cf.json()) as { token: string };
    expect((await post('/api/claim', { seat: 1, name: 'x' })).status).toBe(409);
    expect((await post('/api/claim', 'not json')).status).toBe(400);

    const sseC = await openSse(chaser);
    expect(sseC.res.headers.get('content-type')).toContain('text/event-stream');
    expect(sseC.res.headers.get('cache-control')).toBe('no-store');
    expect(sseC.res.headers.get('x-accel-buffering')).toBe('no');
    const sseF = await openSse(fugitive);
    const sseNone = await openSse(undefined);

    expect((await post('/api/admin/start', { token: chaser })).status).toBe(403);
    expect((await post('/api/admin/start', { token: app.host.adminToken })).status).toBe(200);
    expect((await post('/api/admin/release', { token: app.host.adminToken, seat: 0 })).status).toBe(409); // 開始後は取り消せない

    let moves = 0;
    for (let i = 0; i < 30; i++) {
      const vf = await view(fugitive);
      if (vf.game!.pub.winner) break;
      const fTurn = vf.game!.myTurn;
      const me = fTurn ? fugitive : chaser;
      const other = fTurn ? chaser : fugitive;
      const v = await view(me);
      const mv = v.game!.moves[0];
      const r1 = await post('/api/move', { token: other, ...mv, seq: v.seq });
      expect(r1.status).toBe(409);
      expect(await r1.json()).toEqual({ result: 'not-your-turn' });
      expect((await post('/api/move', { token: me, ...mv, seq: v.seq - 1 })).status).toBe(409);
      expect((await post('/api/move', { token: me, to: -1, mode: 'taxi', seq: v.seq })).status).toBe(400);
      expect((await post('/api/move', { token: 'nope', ...mv, seq: v.seq })).status).toBe(403);
      expect((await post('/api/move', { token: me, ...mv, seq: v.seq })).status).toBe(204);
      moves++;
    }
    expect(moves).toBeGreaterThan(5);
    await wait(150); // SSE が届くのと、心拍(50ms)を待つ

    const g = app.host['state']!;
    const chaserMsgs = sseC.messages();
    expect(chaserMsgs.length).toBeGreaterThan(moves);
    expect(sseC.raw).toContain(': hb');
    for (const m of [...chaserMsgs, ...sseNone.messages()]) {
      if (!m.game) continue;
      expect('secret' in m.game).toBe(false);
      if (m.game.pub.winner) continue;
      expect('final' in m.game).toBe(false);
      expect(m.game.pub.players[0].pos).toBe(-1);
      expect(m.game.pub.players[0].tickets.taxi).toBe(-1);
      expect(m.game.pub.fugitiveTrail).toEqual([]);
    }
    if (!g.winner) {
      expect(sseC.raw).not.toContain('"secret"');
      expect(sseC.raw).not.toContain('fugitiveTrail":[' + g.fugitiveTrail[0]);
    }
    // 逃走者の SSE には秘密が届く
    const fm = sseF.messages().filter((m) => m.game && !m.game.pub.winner);
    expect(fm.length).toBeGreaterThan(0);
    for (const m of fm) expect(m.game!.secret).toBeDefined();
    if (!g.winner) expect(fm[fm.length - 1].game!.secret!.pos).toBe(g.players[0].pos);
    // 接続中の印
    expect((await view()).seats.map((s) => s.connected)).toEqual([true, true]);
  });

  it('静的ファイル: index.html にはオンラインの印を足し、play/ の外は 404', async () => {
    const index = await fetch(`${base}/`);
    expect(index.status).toBe(200);
    expect(index.headers.get('content-type')).toContain('text/html');
    expect(await index.text()).toContain(ONLINE_META);
    const js = readdirSync(resolve(playDir, 'assets')).find((f) => f.endsWith('.js'))!;
    const asset = await fetch(`${base}/assets/${js}`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get('content-type')).toContain('text/javascript');
    expect(await asset.text()).not.toContain(ONLINE_META);
    expect((await fetch(`${base}/nope.html`)).status).toBe(404);
    for (const p of ['/../package.json', '/..%2fpackage.json', '/%2e%2e/package.json', '/assets/../../package.json', '/..%5cpackage.json', '/%2e%2e%2f%2e%2e%2fpackage.json', '/%00']) {
      expect(await rawGet(p), p).toBe(404);
    }
  });
});
