import { describe, expect, it } from 'vitest';
import { chooseMove } from '../src/game/bot';
import {
  MOVES_PER_SEAT, applyMove, createGame, currentSeat, initialBoard, kingThreatened, legalMoves, movesFrom,
} from '../src/game/rules';
import { defaultSettings, sanitizeSettings } from '../src/game/settings';
import type { Board, GameState, Kind, Seat } from '../src/game/types';

const empty = (): Board => Array.from({ length: 9 }, () => Array(9).fill(null));
const put = (b: Board, r: number, c: number, kind: Kind, owner: Seat) => (b[r][c] = { kind, owner });
const game = (count: 3 | 4 = 4): GameState => createGame({ ...defaultSettings(), count, shuffle: false });
const withBoard = (s: GameState, board: Board, turn = 0): GameState => ({ ...s, board, turn });

describe('初期配置', () => {
  it('4人は各10駒、3人は上が空', () => {
    const count = (b: Board, o: number) => b.flat().filter((p) => p?.owner === o).length;
    const b4 = initialBoard([0, 1, 2, 3]);
    expect([0, 1, 2, 3].map((o) => count(b4, o))).toEqual([10, 10, 10, 10]);
    const b3 = initialBoard([0, 1, 3]);
    expect(count(b3, 2)).toBe(0);
  });
  it('左右対称: 下は銀金王金銀の前列に歩歩飛歩歩。左の王は(4,0)、右の王は(4,8)', () => {
    const b = initialBoard([0, 1, 2, 3]);
    expect(b[8].slice(2, 7).map((p) => p?.kind)).toEqual(['S', 'G', 'K', 'G', 'S']);
    expect(b[7].slice(2, 7).map((p) => p?.kind)).toEqual(['P', 'P', 'R', 'P', 'P']);
    expect(b[4][0]?.kind).toBe('K');
    expect(b[4][8]?.kind).toBe('K');
    expect(b[4][1]?.kind).toBe('R'); // 左の飛は王の1つ内側
    expect(b[1][4]?.kind).toBe('R');
  });
  it('3人戦の下席だけ飛がない(歩で埋める)', () => {
    const rooks = (b: Board, o: number) => b.flat().filter((p) => p?.owner === o && p.kind === 'R').length;
    const b3 = initialBoard([0, 1, 3]);
    expect([0, 1, 3].map((o) => rooks(b3, o))).toEqual([0, 1, 1]);
    expect(b3.flat().filter((p) => p?.owner === 0)).toHaveLength(10);
    expect(rooks(initialBoard([0, 1, 2, 3]), 0)).toBe(1);
  });
  it('初期状態では各席に合法手があり、王は誰も狙っていない', () => {
    const s = game();
    for (const seat of s.seats) {
      expect(legalMoves(s.board, seat).length).toBeGreaterThan(0);
      expect(kingThreatened(s.board, seat)).toBe(false);
    }
  });
});

describe('駒の動き(席の向きで回転)', () => {
  it('歩は前へ。下は上へ、左は右へ、上は下へ、右は左へ', () => {
    const b = empty();
    put(b, 4, 4, 'P', 0); expect(movesFrom(b, 4, 4).map((m) => m.to)).toEqual([[3, 4]]);
    b[4][4] = null; put(b, 4, 4, 'P', 1); expect(movesFrom(b, 4, 4).map((m) => m.to)).toEqual([[4, 5]]);
    b[4][4] = null; put(b, 4, 4, 'P', 2); expect(movesFrom(b, 4, 4).map((m) => m.to)).toEqual([[5, 4]]);
    b[4][4] = null; put(b, 4, 4, 'P', 3); expect(movesFrom(b, 4, 4).map((m) => m.to)).toEqual([[4, 3]]);
  });
  it('金は後ろ斜めに行けず、銀は真横と真後ろに行けない', () => {
    const b = empty();
    put(b, 4, 4, 'G', 0);
    expect(movesFrom(b, 4, 4)).toHaveLength(6);
    expect(movesFrom(b, 4, 4).some((m) => m.to[0] === 5 && m.to[1] !== 4)).toBe(false);
    b[4][4] = null; put(b, 4, 4, 'S', 0);
    const to = movesFrom(b, 4, 4).map((m) => `${m.to}`);
    expect(to).toHaveLength(5);
    expect(to).not.toContain('4,3');
    expect(to).not.toContain('5,4');
  });
  it('飛は味方の手前で止まり、敵は取って止まる', () => {
    const b = empty();
    put(b, 4, 4, 'R', 0); put(b, 4, 6, 'P', 0); put(b, 1, 4, 'P', 1);
    const to = movesFrom(b, 4, 4).map((m) => `${m.to}`);
    expect(to).toContain('4,5');
    expect(to).not.toContain('4,6');
    expect(to).toContain('1,4');
    expect(to).not.toContain('0,4');
  });
});

describe('進行', () => {
  it('歩が端に着くと金になり、得点は取った駒の点数', () => {
    const b = empty();
    put(b, 1, 4, 'P', 0); put(b, 8, 4, 'K', 0); put(b, 0, 4, 'S', 1); put(b, 0, 0, 'K', 1);
    let s = withBoard(game(3), b);
    s = applyMove(s, { from: [1, 4], to: [0, 4] });
    expect(s.board[0][4]).toMatchObject({ kind: 'G', promoted: true, owner: 0 });
    expect(s.scores[0]).toBe(3);
  });
  it('王を取ると、その人の単独勝利で終了', () => {
    const b = empty();
    put(b, 4, 4, 'R', 0); put(b, 4, 0, 'K', 1); put(b, 8, 8, 'K', 0);
    const s = applyMove(withBoard(game(3), b), { from: [4, 4], to: [4, 0] });
    expect(s.finished).toBe(true);
    expect(s.reason).toBe('king');
    expect(s.winners).toEqual([0]);
  });
  it('違法手は例外', () => {
    const s = game();
    expect(() => applyMove(s, { from: [8, 4], to: [0, 0] })).toThrow();
    expect(() => applyMove(s, { from: [4, 0], to: [4, 1] })).toThrow(); // 他席の駒
  });
  it('合法手のない席は自動でパスされる', () => {
    const b = empty();
    put(b, 8, 0, 'K', 0); put(b, 0, 0, 'P', 0);
    put(b, 8, 8, 'K', 3);
    // 席1(左)は盤上に駒がなく合法手なし → 席0の次は席3へ
    const s = applyMove(withBoard(game(3), b), { from: [8, 0], to: [7, 0] });
    expect(currentSeat(s)).toBe(3);
  });
  it('手数上限で点数判定。同点首位は引き分け', () => {
    let s = game(3);
    s = { ...s, moves: MOVES_PER_SEAT * 3 - 1 };
    s = applyMove(s, legalMoves(s.board, currentSeat(s))[0]);
    expect(s.finished).toBe(true);
    expect(s.reason).toBe('limit');
    expect(s.winners).toEqual([]);
  });
});

describe('Bot', () => {
  it('王を取れるなら必ず取る', () => {
    const b = empty();
    put(b, 4, 4, 'R', 0); put(b, 4, 0, 'K', 1); put(b, 8, 8, 'K', 0); put(b, 4, 7, 'R', 3); put(b, 0, 8, 'K', 3);
    for (const level of ['easy', 'normal'] as const) {
      const m = chooseMove(withBoard(game(3), b), level);
      expect(m.to).toEqual([4, 0]);
    }
  });
  it('Bot同士の対局が、3人・4人とも必ず終了する', () => {
    for (const count of [3, 4] as const) {
      let s = game(count);
      let guard = 0;
      while (!s.finished && guard++ < 2000) s = applyMove(s, chooseMove(s, guard % 2 ? 'easy' : 'normal'));
      expect(s.finished).toBe(true);
    }
  });
});

describe('設定', () => {
  it('壊れた保存データでも有効な設定になり、人間が最低1人いる', () => {
    const s = sanitizeSettings({ count: 4, players: [{ kind: 'bot' }, { kind: 'bot' }], botLevel: 'x' });
    expect(s.count).toBe(4);
    expect(s.players.slice(0, 4).some((p) => p.kind === 'human')).toBe(true);
    expect(s.botLevel).toBe('normal');
    expect(sanitizeSettings(null).count).toBe(3);
  });
});
