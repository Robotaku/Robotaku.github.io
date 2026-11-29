/** マップ別のルール(人数によって枚数・公開の手数が変わる)が、ゲームに反映されること */
import { describe, it, expect } from 'vitest';
import { createGame } from '../src/game/rules';
import { mulberry32 } from '../src/game/rng';
import type { SeatConfig } from '../src/game/types';
import { getMap } from '../src/maps';

const seats = (n: number): SeatConfig[] => [
  { name: '', isBot: false, role: 'fugitive', difficulty: 'normal' },
  ...Array.from({ length: n }, () => ({ name: '', isBot: true, role: 'chaser' as const, difficulty: 'normal' as const })),
];

describe('京都のルール(追跡者の人数別)', () => {
  const board = getMap('kyoto').board;
  const game = (n: number) => createGame(board, seats(n), mulberry32(1));

  it('追跡者2人は多めの公開(3・7・11・15・19・24)・ブラック1枚、3人は遅い公開(5・12・19・24)・ブラック4枚', () => {
    expect(game(2).revealRounds).toEqual([3, 7, 11, 15, 19, 24]);
    expect(game(2).players[0].tickets.black).toBe(1);
    expect(game(3).revealRounds).toEqual([5, 12, 19, 24]);
    expect(game(3).players[0].tickets.black).toBe(4);
    expect(game(3).players[0].doubleCards).toBe(2);
  });

  it('4人以上はブラック6枚・2×カード3枚', () => {
    expect(game(4).players[0].tickets.black).toBe(6);
    expect(game(4).players[0].doubleCards).toBe(3);
  });

  it('公開の手数は、手数の上限(24)以内', () => {
    for (let n = 2; n <= 7; n++) expect(game(n).revealRounds.every((r) => r >= 1 && r <= game(n).maxRounds)).toBe(true);
  });
});

describe('オリジナルのルールは変わっていない', () => {
  it('追跡者3人: 公開3・8・13・18・24、ブラック3枚、2×2枚', () => {
    const g = createGame(getMap('original').board, seats(3), mulberry32(1));
    expect(g.revealRounds).toEqual([3, 8, 13, 18, 24]);
    expect(g.players[0].tickets.black).toBe(3);
    expect(g.players[0].doubleCards).toBe(2);
  });
});
