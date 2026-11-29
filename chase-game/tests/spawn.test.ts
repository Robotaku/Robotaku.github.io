/** 開始位置(spawn.ts): 追跡者が固まらず、逃走者のすぐ近くからも始まらないこと */
import { describe, it, expect } from 'vitest';
import { BOARD } from '../src/game/board';
import { adjacency, createGame } from '../src/game/rules';
import { mulberry32, shuffle } from '../src/game/rng';
import { pickStarts } from '../src/game/spawn';
import { MAPS } from '../src/maps';
import type { SeatConfig } from '../src/game/types';

const at = new Map(BOARD.stations.map((s) => [s.id, s]));
const px = (a: number, b: number): number => Math.hypot(at.get(a)!.x - at.get(b)!.x, at.get(a)!.y - at.get(b)!.y);
const minPair = (xs: number[]): number => {
  let m = Infinity;
  for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) m = Math.min(m, px(xs[i], xs[j]));
  return m;
};
const SEEDS = 300;

for (const map of MAPS) {
  const board = map.board;
  describe(`開始位置の妥当性 [${board.title}]`, () => {
    it('追跡者1〜7人のどの人数・乱数でも、重複せず、候補の中から選ばれ、逃走者の開始駅の隣にならない', () => {
      const adj = adjacency(board);
      for (let n = 1; n <= 7; n++) {
        for (let s = 1; s <= SEEDS; s++) {
          const st = pickStarts(board, n, mulberry32(s * 977 + n));
          expect(board.fugitiveStarts).toContain(st.fugitive);
          expect(st.chasers).toHaveLength(n);
          expect(new Set(st.chasers).size).toBe(n);
          for (const c of st.chasers) expect(board.chaserStarts).toContain(c);
          const neighbors = new Set(adj[st.fugitive].filter((e) => e.mode !== 'ferry').map((e) => e.to));
          for (const c of st.chasers) expect(neighbors.has(c)).toBe(false);
        }
      }
    });

    it('createGame は pickStarts の結果をそのまま使う(位置・追跡者の開始位置の記録が一致)', () => {
      const seats: SeatConfig[] = [
        { name: '', isBot: false, role: 'fugitive', difficulty: 'normal' },
        ...Array.from({ length: 3 }, () => ({ name: '', isBot: true, role: 'chaser' as const, difficulty: 'normal' as const })),
      ];
      const g = createGame(board, seats, mulberry32(42));
      const st = pickStarts(board, 3, mulberry32(42));
      expect(g.players[0].pos).toBe(st.fugitive);
      expect(g.players.slice(1).map((p) => p.pos)).toEqual(st.chasers);
      expect(g.chaserStart).toEqual(st.chasers);
    });

    it('同じ乱数なら同じ開始位置になる', () => {
      expect(pickStarts(board, 4, mulberry32(9))).toEqual(pickStarts(board, 4, mulberry32(9)));
    });
  });
}

// 距離(px)の下限は、オリジナルの盤面で実測した値(他のマップは、そのマップで測って別に決める)
describe('開始位置の散らばり [オリジナル]', () => {
  // 下限は、3000回の試行で測った最小値(2人501px・3人382px・4人286px・5人228px)に余裕を見たもの
  const MIN_PAIR: Record<number, number> = { 2: 450, 3: 350, 4: 250, 5: 200, 6: 180, 7: 180 };

  it('追跡者どうしの最短距離が、人数ごとの下限を下回らない(隣り合った駅から始まらない)', () => {
    for (let n = 2; n <= 7; n++) {
      for (let s = 1; s <= SEEDS; s++) {
        const st = pickStarts(BOARD, n, mulberry32(s * 31 + n));
        expect(minPair(st.chasers), `追跡者${n}人 seed${s}`).toBeGreaterThanOrEqual(MIN_PAIR[n]);
      }
    }
  });

  it('追跡者と逃走者の開始駅は、2〜4人のとき約300px(約1.5列)以上離れる', () => {
    for (let n = 2; n <= 4; n++) {
      for (let s = 1; s <= SEEDS; s++) {
        const st = pickStarts(BOARD, n, mulberry32(s * 53 + n));
        const nearest = Math.min(...st.chasers.map((c) => px(c, st.fugitive)));
        expect(nearest, `追跡者${n}人 seed${s}`).toBeGreaterThanOrEqual(300);
      }
    }
  });

  it('以前の「完全ランダム」より、散らばりが大きく改善している(2〜5人の平均で1.5倍以上)', () => {
    for (let n = 2; n <= 5; n++) {
      let now = 0, before = 0;
      for (let s = 1; s <= SEEDS; s++) {
        now += minPair(pickStarts(BOARD, n, mulberry32(s * 7 + n)).chasers);
        before += minPair(shuffle(BOARD.chaserStarts, mulberry32(s * 7 + n)).slice(0, n)); // 以前の選び方
      }
      expect(now / before, `追跡者${n}人`).toBeGreaterThan(1.5);
    }
  });

  it('毎回同じ配置にならない(逃走者の開始駅は5か所すべて、追跡者の組は多数、追跡者1の開始駅も変わる)', () => {
    const fugitives = new Set<number>();
    const sets = new Set<string>();
    const firsts = new Set<number>();
    for (let s = 1; s <= SEEDS; s++) {
      const st = pickStarts(BOARD, 3, mulberry32(s * 13));
      fugitives.add(st.fugitive);
      sets.add([...st.chasers].sort((a, b) => a - b).join(','));
      firsts.add(st.chasers[0]);
    }
    expect(fugitives.size).toBe(BOARD.fugitiveStarts.length);
    expect(sets.size).toBeGreaterThanOrEqual(8);
    expect(firsts.size).toBeGreaterThanOrEqual(5);
  });
});
