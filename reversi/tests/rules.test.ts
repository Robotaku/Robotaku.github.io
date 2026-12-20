import { describe, expect, it } from 'vitest';
import { chooseMove } from '../src/game/bot';
import { applyMove, count, initialState, legalMoves, winner } from '../src/game/rules';
import type { Cell, GameState } from '../src/game/rules';

describe('rules', () => {
  it('初期配置は黒2・白2で、黒に4手ある', () => {
    const s = initialState();
    expect(count(s.board)).toEqual({ black: 2, white: 2 });
    expect(legalMoves(s.board, 1).sort((a, b) => a - b)).toEqual([19, 26, 37, 44]);
  });

  it('打つと挟んだ石が裏返り、手番が交代する', () => {
    const s = applyMove(initialState(), 19); // d3
    expect(count(s.board)).toEqual({ black: 4, white: 1 });
    expect(s.current).toBe(2);
  });

  it('打てないマスはエラー', () => {
    expect(() => applyMove(initialState(), 0)).toThrow();
  });

  it('相手が打てないときは自動でパスされる', () => {
    const board: Cell[] = new Array(64).fill(0);
    board[0] = 1;
    board[1] = 2;
    board[2] = 0;
    board[8] = 0;
    const s: GameState = { board, current: 1, finished: false, last: -1, passed: 0 };
    const next = applyMove(s, 2); // 白を取って全滅 → 双方打てず終了
    expect(next.finished).toBe(true);
    expect(winner(next.board)).toBe(1);
  });

  it('Botは常に合法手を返し、ランダム対局が必ず終了する', () => {
    for (const level of ['easy', 'normal'] as const) {
      let s = initialState();
      let guard = 0;
      while (!s.finished && guard++ < 200) {
        const m = chooseMove(s, level);
        expect(legalMoves(s.board, s.current)).toContain(m);
        s = applyMove(s, m);
      }
      expect(s.finished).toBe(true);
      const c = count(s.board);
      expect(c.black + c.white).toBeLessThanOrEqual(64);
    }
  });

  it('hard は easy に勝ち越す', () => {
    let hardWins = 0;
    for (let g = 0; g < 4; g++) {
      let s = initialState();
      const hardIs: 1 | 2 = g % 2 === 0 ? 1 : 2;
      while (!s.finished) {
        s = applyMove(s, chooseMove(s, s.current === hardIs ? 'hard' : 'easy'));
      }
      if (winner(s.board) === hardIs) hardWins++;
    }
    expect(hardWins).toBeGreaterThanOrEqual(3);
  });
});
