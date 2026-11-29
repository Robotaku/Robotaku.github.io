/**
 * オンライン対戦の端末側(src/ui/online/)の純粋な部品の検査。
 *
 *  ・URL のトークンの読み書き(#t= / #a= / ?admin=)
 *  ・ロビーのHTML(名前のエスケープ・開始ボタンの状態)
 *  ・届いたデータ → 画面のデータの変換
 *  ・GameHost(server/core)を直接使い、端末に届くデータから描いた追跡者の画面に、逃走者の駒が一度も出ないこと
 */
import { describe, expect, it } from 'vitest';
import type { SeatView, ServerView } from '../server/core/protocol';
import { GameHost } from '../server/core/session';
import { chooseMove } from '../src/game/bot';
import { mulberry32 } from '../src/game/rng';
import type { SeatConfig } from '../src/game/types';
import { MAPS } from '../src/maps';
import { canStart, hostPanelHtml, isLoopbackUrl, lobbyHtml, type LobbyInput } from '../src/ui/online/screens/lobbyScreen';
import { type ClientUi, toPlayView, toResultView } from '../src/ui/online/toView';
import { buildFragment, parseFragment, takeAdminQuery, tokensFromUrl } from '../src/ui/online/tokens';
import { playViewHtml } from '../src/ui/screens/playScreen';
import { resultViewHtml } from '../src/ui/screens/resultScreen';

const client: ClientUi = { doubleArmed: false, selected: null, inspect: null, hint: false, zoom: 1, showNames: false, showRules: false };

describe('URLのトークン', () => {
  it('#t= と #a= を読み、形の違うものは無視する', () => {
    expect(parseFragment('#t=abc_DEF-123')).toEqual({ seat: 'abc_DEF-123', admin: null });
    expect(parseFragment('#t=tok1x&a=adm9')).toEqual({ seat: 'tok1x', admin: 'adm9' });
    expect(parseFragment('')).toEqual({ seat: null, admin: null });
    expect(parseFragment('#t=<script>')).toEqual({ seat: null, admin: null });
    expect(parseFragment('#t=a%22b')).toEqual({ seat: null, admin: null });
  });

  it('書いた形を読み戻せる', () => {
    expect(buildFragment({ seat: null, admin: null })).toBe('');
    for (const t of [{ seat: 'tok1x', admin: null }, { seat: null, admin: 'admZ' }, { seat: 'a_b-c', admin: 'd-e_f' }]) {
      expect(parseFragment(buildFragment(t))).toEqual(t);
    }
  });

  it('?admin= は取り出して URL から消し、ほかの ? の項目は残す', () => {
    expect(takeAdminQuery('?admin=secretTok')).toEqual({ admin: 'secretTok', search: '' });
    expect(takeAdminQuery('?x=1&admin=secretTok')).toEqual({ admin: 'secretTok', search: '?x=1' });
    expect(takeAdminQuery('')).toEqual({ admin: null, search: '' });
  });

  it('起動時: ?admin= は # のあとに移り、参加用トークンも残る(再読み込みで同じ席・ホストに戻れる)', () => {
    const u = tokensFromUrl('?admin=adm1', '#t=seat1');
    expect(u.tokens).toEqual({ seat: 'seat1', admin: 'adm1' });
    expect(u.search).toBe('');
    expect(parseFragment(u.hash)).toEqual(u.tokens);
    expect(u.search + u.hash).not.toContain('admin=');
    // もう一度読んでも同じ(再読み込み)
    expect(tokensFromUrl(u.search, u.hash).tokens).toEqual(u.tokens);
  });
});

const seat = (over: Partial<SeatView> & { seat: number }): SeatView => ({ role: 'chaser', isBot: false, difficulty: 'normal', name: `P${over.seat}`, claimed: false, connected: false, player: null, ...over });

const lobbyView = (seats: SeatView[], you: number | null = null, admin = false): ServerView => ({ v: 1, phase: 'lobby', mapId: MAPS[0].board.id, seq: 1, seats, you: { seat: you, player: null, admin }, feed: [], game: null });

const input = (view: ServerView, over: Partial<LobbyInput> = {}): LobbyInput => ({ view, admin: view.you.admin, picking: null, nameDraft: '', joinUrl: 'http://host:8787/', reissued: null, message: null, busy: false, showRules: false, ...over });

const startBtn = (html: string): string => /<button[^>]*data-act="start"[^>]*>/.exec(html)![0];

describe('ロビーの画面', () => {
  const evil = '<img src=x onerror=alert(1)>';

  it('席の名前・入力中の名前・お知らせはエスケープされる(タグとして入らない)', () => {
    const seats = [seat({ seat: 0, role: 'fugitive', claimed: true, name: evil }), seat({ seat: 1 }), seat({ seat: 2, isBot: true, name: `"><script>x()</script>` })];
    for (const admin of [false, true]) {
      const html = lobbyHtml(input(lobbyView(seats, null, admin), { admin, picking: 1, nameDraft: `"><img onerror=1>`, message: evil }));
      expect(html).not.toMatch(/<img/i);
      expect(html).not.toMatch(/<script/i);
      expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
      expect(html).toContain('value="&quot;&gt;&lt;img onerror=1&gt;"');
    }
    const panel = hostPanelHtml({ ...lobbyView(seats.map((s, i) => ({ ...s, player: i })), null, true), phase: 'playing' });
    expect(panel).not.toMatch(/<img|<script/i);
    expect(panel).toContain('data-act="botify"');
  });

  it('開始ボタンは、人間の席が全部埋まるまで押せない', () => {
    const open = [seat({ seat: 0, role: 'fugitive', claimed: true }), seat({ seat: 1 }), seat({ seat: 2, isBot: true })];
    expect(canStart(open)).toBe(false);
    const h1 = lobbyHtml(input(lobbyView(open, null, true)));
    expect(startBtn(h1)).toContain('disabled');
    expect(h1).toContain('席2の参加を待っています');

    const full = open.map((s) => ({ ...s, claimed: true }));
    expect(canStart(full)).toBe(true);
    expect(startBtn(lobbyHtml(input(lobbyView(full, null, true))))).not.toContain('disabled');
    // 操作の送信中は押せない
    expect(startBtn(lobbyHtml(input(lobbyView(full, null, true), { busy: true })))).toContain('disabled');
  });

  it('席の組み合わせが正しくない(逃走者がいない)ときも開始できない', () => {
    const noFugitive = [seat({ seat: 0, claimed: true }), seat({ seat: 1, claimed: true })];
    expect(canStart(noFugitive)).toBe(false);
    expect(startBtn(lobbyHtml(input(lobbyView(noFugitive, null, true))))).toContain('disabled');
  });

  it('ホストでない人には、ホストの操作(開始・設定・取り消し)が出ない', () => {
    const seats = [seat({ seat: 0, role: 'fugitive', claimed: true }), seat({ seat: 1, claimed: true })];
    const html = lobbyHtml(input(lobbyView(seats, 0, false)));
    expect(html).not.toMatch(/data-act="(start|release|reissue|del-seat|add-bot)"|data-field="(kind|role|map)"/);
    expect(html).toContain('あなたは <b>席1・逃走者</b>');
  });

  it('参加していない人は空いている人間の席にだけ参加でき、参加済みの人には参加ボタンが出ない', () => {
    const seats = [seat({ seat: 0, role: 'fugitive', claimed: true }), seat({ seat: 1 }), seat({ seat: 2, isBot: true })];
    const html = lobbyHtml(input(lobbyView(seats)));
    expect(html.match(/data-act="pick"/g)).toHaveLength(1);
    expect(html).toContain('data-act="pick" data-i="1"');
    expect(lobbyHtml(input(lobbyView(seats, 0)))).not.toContain('data-act="pick"');
    expect(html).toContain('http://host:8787/'); // 参加のしかた
  });
});

describe('参加のしかたの表示', () => {
  const seats = [seat({ seat: 0, role: 'fugitive', claimed: true }), seat({ seat: 1, claimed: true })];
  it('localhost で開いたホストの画面には localhost のURLを案内せず、コンソールの参加用URLを案内する', () => {
    expect(isLoopbackUrl('http://localhost:8787/')).toBe(true);
    expect(isLoopbackUrl('http://127.0.0.1:8787/')).toBe(true);
    expect(isLoopbackUrl('http://[::1]:8787/')).toBe(true);
    expect(isLoopbackUrl('http://100.101.102.103:8787/')).toBe(false);
    expect(isLoopbackUrl('http://mypc:8787/')).toBe(false);
    const html = lobbyHtml(input(lobbyView(seats, null, true), { joinUrl: 'http://localhost:8787/', reissued: { seat: 1, url: 'http://localhost:8787/#t=newTok' } }));
    expect(html).not.toContain('<code>http://localhost');
    expect(html).toContain('コンソール');
    expect(html).toContain('<code>#t=newTok</code>');
  });
  it('Tailscale のアドレスで開いているときは、そのURLをそのまま見せる', () => {
    const html = lobbyHtml(input(lobbyView(seats, null, true), { joinUrl: 'http://100.64.1.2:8787/', reissued: { seat: 1, url: 'http://100.64.1.2:8787/#t=newTok' } }));
    expect(html).toContain('<code>http://100.64.1.2:8787/</code>');
    expect(html).toContain('<code>http://100.64.1.2:8787/#t=newTok</code>');
  });
});

// ---------------------------------------------------------------- GameHost を直接使った通し

const SEATS: SeatConfig[] = [
  { name: 'Chaser<A>', isBot: false, role: 'chaser', difficulty: 'normal' },
  { name: 'Fugi', isBot: false, role: 'fugitive', difficulty: 'normal' },
  { name: 'Bot1', isBot: true, role: 'chaser', difficulty: 'normal' },
];

describe('オンライン対戦の通し(GameHost → 端末のデータ → 画面)', () => {
  for (const map of MAPS) {
    it(`[${map.board.title}] 追跡者の端末の画面に、逃走者の駒・現在地は終了まで一度も出ない。逃走者の端末には出る`, () => {
      let doubles = 0;
      for (let seed = 1; seed <= 3; seed++) {
        let n = 0;
        const rng = mulberry32(seed * 7);
        const host = new GameHost({ rng, newToken: () => `tok${++n}x` }, { mapId: map.board.id, seats: SEATS });
        const chaser = host.claim(0, 'Chaser<A>');
        const fugitive = host.claim(1, 'Fugi');
        if (!chaser.ok || !fugitive.ok) throw new Error('claim');
        expect(host.start(host.adminToken).ok).toBe(true);

        let steps = 0;
        let fugitiveSaw = 0;
        while (steps < 300) {
          const cv = JSON.parse(JSON.stringify(host.viewFor(chaser.token))) as ServerView;
          const fv = JSON.parse(JSON.stringify(host.viewFor(fugitive.token))) as ServerView;
          const g = host.botTurn()?.state;
          const cHtml = playViewHtml(toPlayView(cv, { ...client, hint: true }));
          const fHtml = playViewHtml(toPlayView(fv, client));
          if (cv.game!.final) break;
          // 追跡者: 逃走者の駒も、秘密の欄もない
          expect(cHtml).not.toContain('fugitive-token');
          expect(cHtml).not.toContain('現在地');
          expect(cHtml).toContain('位置・チケット: 非公開');
          // 逃走者本人: 自分の駒と現在地が見える
          expect(fHtml).toContain('fugitive-token');
          expect(fHtml).toContain('現在地');
          fugitiveSaw++;
          steps++;
          if (g) {
            // Botの手番
            expect(host.applyBotMove(host.generation, cv.seq, chooseMove(g, host.botTurn()!.board, rng))).toBe(true);
            continue;
          }
          const mine = fv.game!.myTurn ? { v: fv, token: fugitive.token } : cv.game!.myTurn ? { v: cv, token: chaser.token } : null;
          expect(mine).not.toBeNull();
          const moves = mine!.v.game!.moves;
          const mv = moves[Math.floor(rng() * moves.length)];
          // 古い seq では受け付けない
          if (steps === 1) expect(host.submitMove(mine!.token, { ...mv, seq: mine!.v.seq - 1 })).toBe('stale');
          // 逃走者は、使えるうちは時々2×カードを使う(1手目に double を付け、2手目は新しい seq で別に送る)
          const useDouble = mine!.v.game!.canDouble && rng() < 0.3;
          if (useDouble) doubles++;
          expect(host.submitMove(mine!.token, { ...mv, seq: mine!.v.seq, ...(useDouble ? { double: true } : {}) })).toBe('ok');
          if (useDouble) {
            const again = host.viewFor(fugitive.token);
            expect(again.game!.pendingDouble || !!again.game!.final).toBe(true);
          }
        }
        // 終了後: だれにでも軌跡が届き、結果画面が作れる
        host.showResult(host.generation);
        const end = JSON.parse(JSON.stringify(host.viewFor(chaser.token))) as ServerView;
        expect(end.phase).toBe('ended');
        const rv = toResultView(end, client);
        expect(rv).not.toBeNull();
        const rHtml = resultViewHtml(rv!, '');
        expect(rHtml).toContain('fugitive-token');
        expect(rHtml).not.toContain('data-act="again"');
        expect(fugitiveSaw).toBeGreaterThan(5);
      }
      expect(doubles).toBeGreaterThan(0); // 2×カードの流れも通っている
    });
  }

  it('ロビーのデータからは、対戦中の画面は作れない(結果画面も作れない)', () => {
    const v = lobbyView([seat({ seat: 0 })]);
    expect(() => toPlayView(v, client)).toThrow();
    expect(toResultView(v, client)).toBeNull();
  });
});
