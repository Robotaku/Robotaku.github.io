/**
 * オンライン対戦で端末へ送るデータ(server/core/views.ts)に、逃走者の秘密が入らないことの検査。
 *
 * 方法: 逃走者の秘密だけを書き換えた2つの局面(公開情報は同じ)から送るデータを作り、JSON の文字列で比べる。
 *  ・逃走者本人以外(各追跡者の席・未参加の人・管理者)に送る文字列は、1文字も違わない
 *  ・逃走者本人に送る文字列は違う(=この検査は違いを検出できる)
 */
import { describe, it, expect } from 'vitest';
import { applyMove, createGame, publicState } from '../src/game/rules';
import { mulberry32 } from '../src/game/rng';
import type { GameState, SeatConfig } from '../src/game/types';
import type { FugitiveSecret as UiSecret, PlayView } from '../src/ui/view';
import { MAPS, getMap } from '../src/maps';
import { chooseMove } from '../src/game/bot';
import type { FugitiveSecret, GameView, PublicMeta, ServerView, Viewer } from '../server/core/protocol';
import { buildView, chaserView, fugitiveView } from '../server/core/views';
import { walk, withOtherSecrets } from './helpers';

// 追跡者も全員「人間の席」にして、手番の席には指せる手が送られる状況も比べる(進行はBotの手で行う)
const seats = (n: number): SeatConfig[] => [
  { name: 'F<b>', isBot: false, role: 'fugitive', difficulty: 'normal' },
  ...Array.from({ length: n }, (_, i) => ({ name: `C${i + 1}`, isBot: i === n - 1 && n > 1, role: 'chaser' as const, difficulty: 'normal' as const })),
];

const meta = (mapId: string, g: GameState | null): PublicMeta => ({
  mapId,
  phase: g ? 'playing' : 'lobby',
  seq: 7,
  seats: [],
  feed: ['ゲーム開始! 逃走者から動きます。'],
});

/** 逃走者以外の見る人: 各追跡者・未参加の人・管理者 */
const others = (g: GameState): Viewer[] => [
  ...g.players.slice(1).map((_, i) => ({ seat: i + 1, player: i + 1, admin: false })),
  { seat: null, player: null, admin: false },
  { seat: null, player: null, admin: true },
];
const fugitiveViewer: Viewer = { seat: 0, player: 0, admin: false };

for (const map of MAPS) {
  const board = map.board;
  describe(`オンラインの送信データの秘密の検査 [${board.title}]`, () => {
    it('逃走者本人以外へ送るJSONは、秘密を書き換えても全局面で1文字も違わない', () => {
      let compared = 0;
      let myTurns = 0;
      for (let seed = 1; seed <= 6; seed++) {
        walk(board, seed * 41, seats(1 + (seed % 4)), (g, rng) => {
          const h = withOtherSecrets(board, g, rng);
          const m = meta(board.id, g);
          for (const viewer of others(g)) {
            const a = JSON.stringify(buildView(g, m, viewer));
            const b = JSON.stringify(buildView(h, m, viewer));
            expect(b).toBe(a);
            const parsed = JSON.parse(a) as ServerView;
            expect(parsed.game!.pub.players[0].pos).toBe(-1);
            expect(parsed.game!.pub.players[0].doubleCards).toBe(-1);
            expect(parsed.game!.pub.players[0].tickets).toEqual({ taxi: -1, bus: -1, metro: -1, black: -1 });
            expect(parsed.game!.pub.fugitiveTrail).toEqual([]);
            expect('secret' in parsed.game!).toBe(false);
            expect('final' in parsed.game!).toBe(false);
            expect(parsed.game!.canDouble).toBe(false);
            if (parsed.game!.myTurn) myTurns++;
            compared++;
          }
          // 公開状態だけから作ったデータと同じ(=完全な状態を使っていない)
          expect(JSON.stringify(buildView(g, m, others(g)[0]))).toBe(JSON.stringify(chaserView(publicState(g), m, others(g)[0])));
        });
      }
      expect(compared).toBeGreaterThan(300);
      expect(myTurns).toBeGreaterThan(30); // 手番の追跡者に指せる手を送る場面も比べている
    });

    it('ロビー(対戦前)のデータは、だれが見ても game が null', () => {
      const v = buildView(null, meta(board.id, null), { seat: null, player: null, admin: false });
      expect(v.game).toBeNull();
      expect(v.phase).toBe('lobby');
    });

    it('(検査の有効性)逃走者本人へ送るJSONは、秘密が違えば違い、秘密が入っている', () => {
      let differs = 0;
      walk(board, 5, seats(3), (g, rng) => {
        const h = withOtherSecrets(board, g, rng);
        const m = meta(board.id, g);
        const a = buildView(g, m, fugitiveViewer);
        if (JSON.stringify(buildView(h, m, fugitiveViewer)) !== JSON.stringify(a)) differs++;
        expect(a.game!.secret).toEqual({ pos: g.players[0].pos, tickets: g.players[0].tickets, doubleCards: g.players[0].doubleCards });
        expect(a.game!.pub.players[0].pos).toBe(-1); // 盤面用の公開状態は、本人にも秘密を含まない
        expect(a.game!.pub.fugitiveTrail).toEqual([]); // 軌跡は終了まで送らない
        expect('final' in a.game!).toBe(false);
        if (g.turn === 0) expect(a.game!.moves.length).toBeGreaterThan(0);
        else expect(a.game!.moves).toEqual([]);
      });
      expect(differs).toBeGreaterThan(10);
    });

    it('勝敗が決まったら、全員に軌跡を含む完全な状態(final)が届く。それまでは届かない', () => {
      const rng = mulberry32(3);
      let g = createGame(board, seats(2), rng);
      while (!g.winner) {
        expect('final' in buildView(g, meta(board.id, g), others(g)[0]).game!).toBe(false);
        g = applyMove(g, board, chooseMove(g, board, rng));
      }
      for (const viewer of [...others(g), fugitiveViewer]) {
        const v = JSON.parse(JSON.stringify(buildView(g, meta(board.id, g), viewer))) as ServerView;
        expect(v.game!.final).toEqual(g);
        expect(v.game!.final!.fugitiveTrail.length).toBeGreaterThan(1);
        expect(v.game!.myTurn).toBe(false);
        expect(v.game!.thinking).toBe(false);
      }
    });
  });
}

describe('送信データの作り方の決まり', () => {
  it('chaserView に完全な状態を渡すと例外になる(秘密を入れる経路がない)', () => {
    const board = MAPS[0].board;
    const g = createGame(board, seats(2), mulberry32(1));
    expect(() => chaserView(g, meta(board.id, g), others(g)[0])).toThrow();
    expect(() => fugitiveView(g, meta(board.id, g), fugitiveViewer)).not.toThrow();
  });

  it('端末側で PlayView(画面のデータ)に変換できる', () => {
    // 型の互換性: 送る形と画面の形がずれたら、ここが型エラーになる
    const sameSecret = (s: FugitiveSecret): UiSecret => s;
    const toPlayView = (v: ServerView): Omit<PlayView, 'doubleArmed' | 'selected' | 'inspect' | 'hint' | 'zoom' | 'showNames' | 'showRules' | 'localDebugPos'> => {
      const g: GameView = v.game!;
      const map = getMap(v.mapId);
      return { board: map.board, map, pub: g.pub, secret: g.secret ? sameSecret(g.secret) : null, myTurn: g.myTurn, moves: g.moves, canDouble: g.canDouble, pendingDouble: g.pendingDouble, feed: v.feed, turnName: g.turnName, waitingFor: g.waitingFor, thinking: g.thinking };
    };
    const board = MAPS[1].board;
    const g = createGame(board, seats(2), mulberry32(2));
    const pv = toPlayView(JSON.parse(JSON.stringify(buildView(g, meta(board.id, g), fugitiveViewer))));
    expect(pv.board.id).toBe(board.id);
    expect(pv.secret!.pos).toBe(g.players[0].pos);
    expect(pv.turnName).toBe('F&lt;b&gt;'); // 名前はエスケープ済み
  });
});
