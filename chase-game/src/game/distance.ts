/** 駅同士の最短距離。Botが「どれだけ近いか」を測るのに使う。 */
import type { Board } from './types';
import { adjacency } from './rules';

const distCache = new WeakMap<Board, number[][]>();

/** 全駅間の最短ホップ数(手段を問わない無向グラフ上のBFS)。追跡者が乗れない船は含めない。 */
export function distanceMatrix(board: Board): number[][] {
  let m = distCache.get(board);
  if (m) return m;
  const adj = adjacency(board);
  const n = adj.length;
  m = Array.from({ length: n }, () => new Array<number>(n).fill(Infinity));
  for (const st of board.stations) {
    const d = m[st.id];
    d[st.id] = 0;
    const q = [st.id];
    for (let h = 0; h < q.length; h++) {
      const u = q[h];
      for (const e of adj[u]) {
        if (e.mode === 'ferry') continue;
        if (d[e.to] === Infinity) {
          d[e.to] = d[u] + 1;
          q.push(e.to);
        }
      }
    }
  }
  distCache.set(board, m);
  return m;
}
