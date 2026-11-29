/**
 * 表示用データ(PlayView)に、逃走者の秘密が入っていないことの検査。
 *
 * 方法: 逃走者の秘密だけを書き換えた2つの局面(公開情報は同じ)から、それぞれ PlayView を作って比べる。
 *  ・逃走者本人以外が見るデータは、完全に同じ(=秘密を含まない)
 *  ・逃走者本人が見るデータは、違う(=この検査は違いを検出できる)
 */
import { describe, it, expect } from 'vitest';
import { chooseMove } from '../src/game/bot';
import { applyMove, createGame } from '../src/game/rules';
import { mulberry32 } from '../src/game/rng';
import type { Board, GameState, SeatConfig } from '../src/game/types';
import { MAPS } from '../src/maps';
import { ui } from '../src/ui/state';
import { localView } from '../src/ui/view';
import { withOtherSecrets } from './helpers';

const seats = (n: number, botFugitive = false): SeatConfig[] => [
  { name: 'A', isBot: botFugitive, role: 'fugitive', difficulty: 'normal' },
  ...Array.from({ length: n }, (_, i) => ({ name: `C${i + 1}`, isBot: i > 0, role: 'chaser' as const, difficulty: 'normal' as const })),
];

function viewOf(board: Board, g: GameState, holder: number | null, thinking: boolean) {
  ui.board = board;
  ui.game = g;
  ui.holder = holder;
  ui.thinking = thinking;
  ui.debug = false;
  ui.hint = true;
  ui.selected = null;
  ui.doubleArmed = false;
  ui.inspect = null;
  ui.feed = [];
  return localView(ui);
}

for (const map of MAPS) {
  const board = map.board;
  describe(`表示用データの秘密の検査 [${board.title}]`, () => {
    it('逃走者本人以外が見るデータ(追跡者の手番・Botの手番・逃走者の手番を追跡者が見ている画面)には、逃走者の位置・チケット・2×・軌跡が入らない', () => {
      let checked = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const rng = mulberry32(seed * 13);
        let g = createGame(board, seats(1 + (seed % 3), seed % 2 === 0), rng);
        for (let step = 0; !g.winner && step < 200; step++) {
          const cur = g.players[g.turn];
          const h = withOtherSecrets(board, g, mulberry32(seed * 7 + step), 'canMove');
          // 手番の本人が見る画面(追跡者のときだけ)・Botが考えている画面・手番でない追跡者が見ている画面
          const cases: [number | null, boolean][] = [[g.turn === 1 ? 2 : 1, false]];
          if (cur.isBot) cases.push([null, true]);
          else if (cur.role === 'chaser') cases.push([g.turn, false]);
          for (const [holder, thinking] of cases) {
            const a = viewOf(board, g, holder, thinking);
            const b = viewOf(board, h, holder, thinking);
            expect(a.secret).toBeNull();
            expect(a.pub.players[0].pos).toBe(-1);
            expect(a.pub.players[0].doubleCards).toBe(-1);
            expect(a.pub.fugitiveTrail).toEqual([]);
            expect(a.localDebugPos).toBeNull();
            expect(b).toEqual(a);
            checked++;
          }
          g = applyMove(g, board, chooseMove(g, board, rng));
        }
      }
      expect(checked).toBeGreaterThan(20);
    });

    it('(検査の有効性)逃走者本人のデータには秘密が入り、秘密が違えばデータも違う', () => {
      const g = createGame(board, seats(2), mulberry32(5));
      const h = withOtherSecrets(board, g, mulberry32(9), 'canMove');
      const a = viewOf(board, g, 0, false);
      const b = viewOf(board, h, 0, false);
      expect(a.secret).toEqual({ pos: g.players[0].pos, tickets: g.players[0].tickets, doubleCards: g.players[0].doubleCards });
      expect(a.pub.players[0].pos).toBe(-1); // 盤面に渡す公開状態は、本人の画面でも秘密を含まない
      expect(b).not.toEqual(a);
    });
  });
}
