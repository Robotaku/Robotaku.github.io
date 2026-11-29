/**
 * オンライン対戦のゲーム(server/core/session.ts)と、Botを進める係(server/core/botDriver.ts)の検査。
 *
 *  ・Botだけで最後まで進め、各席へ送ったデータを記録する。追跡者へのデータは、公開状態だけから作ったものと同じ
 *  ・秘密だけが違う2つのゲームで、追跡者が手を送った結果(受付・手番違い・古い・指せない)が同じ
 *  ・参加の締め切り・管理者だけの操作・席とプレイヤー番号の対応・2×カードの2手・final は勝敗後だけ
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canDouble, createGame, legalMoves, publicState } from '../src/game/rules';
import { mulberry32 } from '../src/game/rng';
import type { Board, GameState, Move, SeatConfig } from '../src/game/types';
import { MAPS } from '../src/maps';
import { BOT_DELAY, BotDriver, RESULT_DELAY } from '../server/core/botDriver';
import type { MoveResult, ServerView } from '../server/core/protocol';
import { GameHost, type HostDeps } from '../server/core/session';
import { chaserView } from '../server/core/views';

const human = (name: string, role: SeatConfig['role'] = 'chaser'): SeatConfig => ({ name, isBot: false, role, difficulty: 'normal' });
const bot = (name: string, role: SeatConfig['role'] = 'chaser'): SeatConfig => ({ name, isBot: true, role, difficulty: 'normal' });

function counterTokens(prefix = 't'): () => string {
  let n = 0;
  return () => `${prefix}${++n}`;
}

/** テスト用に、GameHost の中の完全な状態を読む */
const stateOf = (host: GameHost): GameState | null => host['state'];

function makeHost(seats: SeatConfig[], extra: Partial<HostDeps> = {}, mapId = MAPS[0].board.id): GameHost {
  return new GameHost({ rng: mulberry32(1), newToken: counterTokens(), ...extra }, { mapId, seats });
}

describe('Botだけの対戦を最後まで(偽のタイマー)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  for (const map of MAPS) {
    it(`各席へのデータを記録し、追跡者へのデータは公開状態だけから作ったものと同じ [${map.board.title}]`, () => {
      // 逃走者は席2。人間の席に参加してから、全員をBotに替えて最後まで進める
      const seats = [human('A'), human('B'), human('F', 'fugitive'), bot('Z')];
      const sent: Record<string, string[]> = { A: [], B: [], F: [], none: [] };
      const expected: Record<string, string[]> = { A: [], B: [], none: [] };
      let driver: BotDriver | null = null;
      const tokens: Record<string, string> = {};
      const host: GameHost = new GameHost(
        {
          rng: mulberry32(map.board.id.length * 7),
          newToken: counterTokens(),
          onChange: () => {
            for (const k of ['A', 'B', 'F']) if (tokens[k]) sent[k].push(JSON.stringify(host.viewFor(tokens[k])));
            sent.none.push(JSON.stringify(host.viewFor(undefined)));
            const g = stateOf(host);
            // 追跡者の席(A・B)と未参加の人: 対戦中(勝敗前)は公開状態だけから作り直したものと比べる。ロビー・終局後はそのまま
            for (const k of ['A', 'B', 'none']) {
              if (k !== 'none' && !tokens[k]) continue;
              if (g && !g.winner) expected[k].push(JSON.stringify(chaserView(publicState(g), host.publicMeta(), host.viewerOf(tokens[k]))));
              else expected[k].push(sent[k][sent[k].length - 1]);
            }
            driver?.poke();
          },
        },
        { mapId: map.board.id, seats },
      );
      for (const [k, i] of [['A', 0], ['B', 1], ['F', 2]] as const) {
        const r = host.claim(i, k);
        if (!r.ok) throw new Error(r.error);
        tokens[k] = r.token;
      }
      driver = new BotDriver(host, { now: () => Date.now(), setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h as number) }, mulberry32(99));
      expect(host.start(host.adminToken).ok).toBe(true);
      for (const i of [0, 1, 2]) expect(host.botify(host.adminToken, i).ok).toBe(true);
      expect(stateOf(host)!.players.every((p) => p.isBot)).toBe(true);

      // Botは毎回ちょうど BOT_DELAY で指す(偽の時計では考える時間が0)
      let moves = 0;
      while (!stateOf(host)!.winner) {
        const before = stateOf(host)!;
        vi.advanceTimersByTime(BOT_DELAY - 1);
        expect(stateOf(host)).toBe(before);
        vi.advanceTimersByTime(1);
        expect(stateOf(host)).not.toBe(before);
        moves++;
        expect(moves).toBeLessThan(300);
      }
      expect(host.phase).toBe('playing');
      vi.advanceTimersByTime(RESULT_DELAY);
      expect(host.phase).toBe('ended');
      expect(vi.getTimerCount()).toBe(0);

      // 追跡者の席へ送ったデータ = 公開状態だけから作ったデータ
      expect(sent.A).toEqual(expected.A);
      expect(sent.B).toEqual(expected.B);
      expect(sent.none).toEqual(expected.none);
      const parsedA = sent.A.map((s) => JSON.parse(s) as ServerView);
      const parsedF = sent.F.map((s) => JSON.parse(s) as ServerView);
      for (const v of [...parsedA, ...sent.B.map((s) => JSON.parse(s) as ServerView), ...sent.none.map((s) => JSON.parse(s) as ServerView)]) {
        if (!v.game) continue;
        expect('secret' in v.game).toBe(false);
        if (!v.game.pub.winner) {
          expect(v.game.pub.players[0].pos).toBe(-1);
          expect('final' in v.game).toBe(false);
        } else expect(v.game.final!.fugitiveTrail.length).toBeGreaterThan(1); // final は勝敗が決まってから
      }
      // 逃走者の席には、対戦中ずっと秘密が届く
      const fGames = parsedF.filter((v) => v.game && !v.game.pub.winner);
      expect(fGames.length).toBeGreaterThan(moves / 2);
      for (const v of fGames) expect(v.game!.secret).toBeDefined();
      expect(parsedA[parsedA.length - 1].phase).toBe('ended');
    });
  }

  it('Botが考えるのにかかった時間は、待ち時間から差し引く(手が届くまでの時間は一定)', () => {
    let now = 0;
    const timers: { fn: () => void; ms: number }[] = [];
    const clock = {
      now: () => (now += 300), // 呼ぶたびに300ms進む = 考えるのに300msかかった
      setTimeout: (fn: () => void, ms: number) => timers.push({ fn, ms }),
      clearTimeout: () => {},
    };
    const host = makeHost([bot('F', 'fugitive'), human('A')]);
    const driver = new BotDriver(host, clock, mulberry32(3));
    host.claim(1, 'A');
    host.start(host.adminToken);
    driver.poke();
    expect(timers).toHaveLength(1);
    expect(timers[0].ms).toBe(0); // まず、いまの処理を返し終えるのを待つ
    driver.poke(); // 同じ局面で呼び直しても、予約は増えない
    expect(timers).toHaveLength(1);
    timers[0].fn(); // ここで考える(300msかかった)
    expect(timers).toHaveLength(2);
    expect(timers[1].ms).toBe(BOT_DELAY - 300);
    driver.poke();
    expect(timers).toHaveLength(2);
  });

  it('人間が手を送ったとき、次のBotはその場では考えない(応答の速さから秘密が漏れない)', () => {
    const timers: { fn: () => void; ms: number }[] = [];
    let botRngCalls = 0;
    const botRng = mulberry32(8);
    let driver: BotDriver | null = null;
    const host = new GameHost(
      { rng: mulberry32(2), newToken: counterTokens(), onChange: () => driver?.poke() },
      { seats: [bot('F', 'fugitive'), human('A')] },
    );
    driver = new BotDriver(host, { now: () => 0, setTimeout: (fn: () => void, ms: number) => timers.push({ fn, ms }), clearTimeout: () => {} }, () => {
      botRngCalls++;
      return botRng();
    });
    const a = host.claim(1, 'A');
    if (!a.ok) throw new Error();
    host.start(host.adminToken);
    const run = () => {
      while (timers.length) timers.shift()!.fn();
    };
    for (let i = 0; i < 5 && !stateOf(host)!.winner; i++) {
      run(); // 逃走者Botが指す
      const v = host.viewFor(a.token);
      if (!v.game!.myTurn) break;
      const before = botRngCalls;
      expect(host.submitMove(a.token, { ...v.game!.moves[0], seq: v.seq })).toBe('ok');
      expect(botRngCalls).toBe(before); // 応答を返すまでに、Botは考えていない
      if (!stateOf(host)!.winner) expect(timers.map((t) => t.ms)).toEqual([0]);
    }
    expect(botRngCalls).toBeGreaterThan(0);
  });

  it('ゲームを作り直したら、古いBotの予約は捨てる', () => {
    const host = makeHost([bot('F', 'fugitive'), human('A')]);
    const driver = new BotDriver(host, { now: () => Date.now(), setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h as number) }, mulberry32(3));
    host.claim(1, 'A');
    host.start(host.adminToken);
    driver.poke();
    const first = stateOf(host);
    host.again(host.adminToken); // poke を呼ばない(古い予約が残ったまま)
    const second = stateOf(host);
    vi.advanceTimersByTime(BOT_DELAY);
    expect(stateOf(host)).toBe(second); // 古い予約は無視された
    expect(second).not.toBe(first);
  });
});

describe('秘密だけが違う2つのゲームで、追跡者が手を送った結果は同じ', () => {
  for (const map of MAPS) {
    it(`手番違い・古い・指せない・受付が、すべて同じ [${map.board.title}]`, () => {
      const board = map.board;
      // 逃走者はいつもブラックで動き、位置は公開しない(=両方のゲームで公開情報が同じになる)
      const common = (g: GameState): GameState => {
        g.revealRounds = [];
        g.players[0].tickets.black = 99;
        return g;
      };
      const other = (b: Board, g: GameState): GameState => {
        const taken = new Set(g.players.map((p) => p.pos));
        const to = b.stations.map((s) => s.id).find((id) => !taken.has(id) && b.fugitiveStarts.includes(id)) ?? b.stations.find((s) => !taken.has(s.id))!.id;
        g.players[0].pos = to;
        g.players[0].tickets.taxi = 1;
        g.players[0].doubleCards = 0;
        g.fugitiveTrail = [to];
        return g;
      };
      const seats = [human('F', 'fugitive'), human('A'), human('B')];
      const hA = makeHost(seats, { createGame: (b, s, r) => common(createGame(b, s, r)) }, board.id);
      const hB = makeHost(seats, { createGame: (b, s, r) => other(b, common(createGame(b, s, r))) }, board.id);
      const tok = (h: GameHost) => [0, 1, 2].map((i) => {
        const r = h.claim(i, `P${i}`);
        if (!r.ok) throw new Error(r.error);
        return r.token;
      });
      const [fA, ...cA] = tok(hA);
      const [fB, ...cB] = tok(hB);
      hA.start(hA.adminToken);
      hB.start(hB.adminToken);
      expect(stateOf(hA)!.players[0].pos).not.toBe(stateOf(hB)!.players[0].pos);

      const rng = mulberry32(5);
      let chaserTurns = 0;
      for (let step = 0; step < 120; step++) {
        const a = stateOf(hA)!;
        const b = stateOf(hB)!;
        if (a.winner || b.winner) break;
        // 追跡者に送るデータは同じ
        for (let i = 0; i < 2; i++) expect(JSON.stringify(hB.viewFor(cB[i]))).toBe(JSON.stringify(hA.viewFor(cA[i])));
        const seq = hA.viewFor(cA[0]).seq;
        if (a.turn === 0) {
          // 逃走者の手は両方でブラック(行き先はそれぞれ違ってよい)
          const ma = legalMoves(a, board, 0).find((m) => m.mode === 'black');
          const mb = legalMoves(b, board, 0).find((m) => m.mode === 'black');
          if (!ma || !mb) break;
          // 逃走者の番に、追跡者が送っても同じ結果
          const tryA = hA.submitMove(cA[0], { to: ma.to, mode: 'taxi', seq });
          const tryB = hB.submitMove(cB[0], { to: ma.to, mode: 'taxi', seq });
          expect(tryB).toBe(tryA);
          expect(tryA).toBe('not-your-turn');
          expect(hA.submitMove(fA, { ...ma, seq })).toBe('ok');
          expect(hB.submitMove(fB, { ...mb, seq })).toBe('ok');
          continue;
        }
        chaserTurns++;
        const ci = a.turn - 1; // 手番の追跡者の席(席1→プレイヤー1、席2→プレイヤー2)
        const pub = publicState(a);
        const legal = legalMoves(pub, board, a.turn);
        const avoid = new Set([a.players[0].pos, b.players[0].pos]);
        const safe = legal.filter((m) => !avoid.has(m.to));
        const adj = legal[0] ?? { to: board.stations[0].id, mode: 'taxi' as const };
        const attempts: [number, Partial<Move> & { seq: number }][] = [
          [1 - ci, { to: adj.to, mode: adj.mode, seq }], // 手番でない追跡者
          [ci, { to: adj.to, mode: adj.mode, seq: seq - 1 }], // 古い seq
          [ci, { to: -3, mode: 'taxi', seq }], // ない駅
          [ci, { to: adj.to, mode: 'black', seq }], // 追跡者はブラックを持たない
          [ci, { to: adj.to, mode: adj.mode, double: true, seq }], // 追跡者は2×を使えない
          [ci, { to: a.players[ci + 1].pos, mode: 'taxi', seq }], // 動かない手
          [ci, { to: 'x' as unknown as number, mode: 'bus', seq }], // 形が違う
          // 指せない行き先を総当たり(指せる手は送らない。受け付けると局面が進むため)
          ...board.stations
            .filter((s) => !avoid.has(s.id) && !legal.some((m) => m.to === s.id && m.mode === 'bus'))
            .map((s): [number, Partial<Move> & { seq: number }] => [ci, { to: s.id, mode: 'bus', seq }]),
        ];
        const resA: MoveResult[] = attempts.map(([c, m]) => hA.submitMove(cA[c], m));
        const resB: MoveResult[] = attempts.map(([c, m]) => hB.submitMove(cB[c], m));
        expect(resB).toEqual(resA);
        expect(resA.slice(0, 7)).toEqual(['not-your-turn', 'stale', 'illegal', 'illegal', 'illegal', 'illegal', 'illegal']);
        // 総当たり: 合法かどうかの判定も同じ
        const probes = board.stations.filter((s) => !avoid.has(s.id)).flatMap((s) => (['taxi', 'bus', 'metro'] as const).map((mode) => ({ to: s.id, mode })));
        for (const p of probes) {
          const isLegalA = legal.some((m) => m.to === p.to && m.mode === p.mode);
          expect(isLegalA).toBe(legalMoves(publicState(b), board, b.turn).some((m) => m.to === p.to && m.mode === p.mode));
        }
        if (safe.length === 0) break;
        const mv = safe[Math.floor(rng() * safe.length)];
        expect(hA.submitMove(cA[ci], { ...mv, seq })).toBe('ok');
        expect(hB.submitMove(cB[ci], { ...mv, seq })).toBe('ok');
      }
      expect(chaserTurns).toBeGreaterThan(10);
    });
  }
});

describe('参加・管理・席とプレイヤー番号', () => {
  it('参加は対戦開始で締め切られ、人間の席が全部埋まらないと始められない', () => {
    const host = makeHost([human('F', 'fugitive'), human('A'), bot('Z')]);
    const f = host.claim(0, 'ふ');
    expect(f.ok).toBe(true);
    expect(host.claim(0, 'other').ok).toBe(false); // 参加済み
    expect(host.claim(2, 'bot').ok).toBe(false); // Botの席
    expect(host.claim(9, 'x').ok).toBe(false);
    expect(host.start(host.adminToken).ok).toBe(false); // 席1が空き
    expect(host.claim(1, '<script>A</script>').ok).toBe(true);
    expect(host.viewFor(undefined).seats[1].name).toBe('scriptA/script'); // HTMLの記号は取り除く
    expect(host.start('not-admin').ok).toBe(false);
    expect(host.start(host.adminToken).ok).toBe(true);
    // 開始後は、参加も取り消しもできない
    expect(host.release(host.adminToken, 1).ok).toBe(false);
    expect(host.configure(host.adminToken, { mapId: MAPS[1].board.id }).ok).toBe(false);
    host.reset(host.adminToken);
    expect(host.phase).toBe('lobby');
    expect(host.viewFor(f.ok ? f.token : '').you.seat).toBe(0); // ロビーに戻ってもトークンはそのまま
  });

  it('取り消し・作り直しは管理者だけ。作り直すと古いトークンは使えない', () => {
    const host = makeHost([human('F', 'fugitive'), human('A')]);
    const a = host.claim(1, 'A');
    if (!a.ok) throw new Error();
    expect(host.release(a.token, 1).ok).toBe(false);
    expect(host.reissue(a.token, 1).ok).toBe(false);
    expect(host.reissue('', 1).ok).toBe(false);
    const re = host.reissue(host.adminToken, 1);
    if (!re.ok) throw new Error();
    expect(host.viewFor(a.token).you.seat).toBeNull();
    expect(host.viewFor(re.token).you.seat).toBe(1);
    expect(host.release(host.adminToken, 1).ok).toBe(true);
    expect(host.viewFor(re.token).you.seat).toBeNull();
    expect(host.viewFor(undefined).seats[1].claimed).toBe(false);
    expect(host.claim(1, 'A2').ok).toBe(true);
    expect(host.botify(host.adminToken, 1).ok).toBe(false); // 対戦前
    expect(host.configure('x', { mapId: MAPS[1].board.id }).ok).toBe(false);
    expect(host.configure(host.adminToken, { seats: [bot('F', 'fugitive'), bot('Z')] }).ok).toBe(false); // 人間が0人
    expect(host.configure(host.adminToken, { mapId: 'nope' }).ok).toBe(false);
    expect(host.configure(host.adminToken, { mapId: MAPS[1].board.id }).ok).toBe(true);
    expect(host.viewFor(undefined).mapId).toBe(MAPS[1].board.id);
  });

  it('逃走者が席2のとき、席とプレイヤー番号が正しく対応し、秘密は席2にだけ届く', () => {
    const host = makeHost([human('A'), human('B'), human('F', 'fugitive'), bot('Z')]);
    const t = [0, 1, 2].map((i) => {
      const r = host.claim(i, `N${i}`);
      if (!r.ok) throw new Error();
      return r.token;
    });
    host.start(host.adminToken);
    const g = stateOf(host)!;
    expect(g.players.map((p) => p.name)).toEqual(['N2', 'N0', 'N1', 'Z']);
    expect(t.map((x) => host.viewFor(x).you.player)).toEqual([1, 2, 0]);
    expect(host.viewFor(undefined).seats.map((s) => s.player)).toEqual([1, 2, 0, 3]);
    expect(host.viewFor(t[2]).game!.secret!.pos).toBe(g.players[0].pos);
    expect('secret' in host.viewFor(t[0]).game!).toBe(false);
    expect('secret' in host.viewFor(t[1]).game!).toBe(false);
    expect('secret' in host.viewFor(host.adminToken).game!).toBe(false);
    expect(host.viewFor(host.adminToken).you.admin).toBe(true);
    // 逃走者の番: 席2だけが指せる
    const mv = host.viewFor(t[2]).game!.moves[0];
    const seq = host.viewFor(t[2]).seq;
    expect(host.submitMove(t[0], { ...mv, seq })).toBe('not-your-turn');
    expect(host.submitMove('bogus', { ...mv, seq })).toBe('bad-token');
    expect(host.submitMove(t[2], { ...mv, seq })).toBe('ok');
    expect(stateOf(host)!.turn).toBe(1);
    expect(host.viewFor(t[0]).game!.myTurn).toBe(true); // 席0 = プレイヤー1
    expect(host.viewFor(t[1]).game!.myTurn).toBe(false);
    // again でも同じ対応・同じトークン
    host.again(host.adminToken);
    expect(t.map((x) => host.viewFor(x).you.player)).toEqual([1, 2, 0]);
  });

  it('2×カードは2手に分けて送る(1手目に double、2手目は普通の手)', () => {
    for (let seed = 1; seed < 30; seed++) {
      const host = new GameHost({ rng: mulberry32(seed), newToken: counterTokens() }, { seats: [human('F', 'fugitive'), human('A')] });
      const f = host.claim(0, 'F');
      host.claim(1, 'A');
      if (!f.ok) throw new Error();
      host.start(host.adminToken);
      const v = host.viewFor(f.token);
      expect(v.game!.canDouble).toBe(canDouble(stateOf(host)!));
      if (!v.game!.canDouble) continue;
      const first = v.game!.moves.find((m) => m.mode !== 'black')!;
      expect(host.submitMove(f.token, { ...first, double: true, seq: v.seq })).toBe('ok');
      const mid = host.viewFor(f.token);
      expect(mid.seq).toBe(v.seq + 1);
      expect(mid.game!.pendingDouble).toBe(true);
      expect(mid.game!.myTurn).toBe(true);
      expect(mid.game!.canDouble).toBe(false);
      const second = mid.game!.moves.find((m) => m.mode !== 'black')!;
      expect(host.submitMove(f.token, { ...second, seq: v.seq })).toBe('stale');
      expect(host.submitMove(f.token, { ...second, double: true, seq: mid.seq })).toBe('illegal');
      expect(host.submitMove(f.token, { ...second, seq: mid.seq })).toBe('ok');
      const g = stateOf(host)!;
      expect(g.turn).toBe(1);
      expect(g.log.map((e) => e.double)).toEqual([true, true]);
      expect(g.players[0].doubleCards).toBe(0);
      expect(host.viewFor(undefined).feed.some((s) => s.includes('2×カードを使用'))).toBe(true);
      return;
    }
    throw new Error('2×カードを使える局面が見つからない');
  });

  it('final は勝敗が決まってから。行動ログの終了理由はエスケープされる', () => {
    const host = makeHost([human('F', 'fugitive'), human('<i>')]);
    const f = host.claim(0, 'F');
    const a = host.claim(1, 'A&B');
    if (!f.ok || !a.ok) throw new Error();
    host.start(host.adminToken);
    // 両方の席を人間のまま、合法手を順に指して終局まで進める
    const rng = mulberry32(4);
    for (let i = 0; i < 300 && !stateOf(host)!.winner; i++) {
      const g = stateOf(host)!;
      const tok = g.turn === 0 ? f.token : a.token;
      const v = host.viewFor(tok);
      expect('final' in v.game!).toBe(false);
      const ms = v.game!.moves;
      expect(host.submitMove(tok, { ...ms[Math.floor(rng() * ms.length)], seq: v.seq })).toBe('ok');
    }
    const end = host.viewFor(a.token);
    expect(end.game!.final!.fugitiveTrail).toEqual(stateOf(host)!.fugitiveTrail);
    expect(host.submitMove(a.token, { to: 1, mode: 'taxi', seq: end.seq })).toBe('not-playing');
    expect(end.feed.join('')).not.toMatch(/<|&(?!amp;|lt;|gt;|quot;|#39;)/);
  });
});
