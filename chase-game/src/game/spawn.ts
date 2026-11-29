/**
 * 開始位置の選び方。追跡者どうしが固まったり、逃走者のすぐ近くから始まったりしないよう、
 * 散らばった組み合わせを選ぶ。純粋な関数(乱数は引数で受け取る)。
 */
import { rulesOf } from './config';
import { type Rng, pick, shuffle } from './rng';
import type { Board } from './types';

export interface Starts {
  fugitive: number;
  /** 追跡者の開始駅(追跡者1から順)。 */
  chasers: number[];
}

/**
 * 逃走者の開始駅を候補から選び、追跡者の開始駅を「散らばりの良い組み合わせ」から選ぶ。
 *
 * 組み合わせの良さ(大きいほど良い) = min( 追跡者どうしの最短距離, 重み × 逃走者との最短距離 )  [盤面上の距離px]
 * 全組み合わせ(候補15駅から最大7駅=最大6435通り)を評価し、最良の点の 85% 以上の組から
 * 一様にランダムに選ぶ。最良だけにしないのは、毎回同じ配置にならないようにするため。
 */
export function pickStarts(board: Board, chaserCount: number, rng: Rng): Starts {
  const rules = rulesOf(board);
  const fugitive = pick(board.fugitiveStarts, rng);
  const at = new Map(board.stations.map((s) => [s.id, s]));
  const dist = (a: number, b: number): number => Math.hypot(at.get(a)!.x - at.get(b)!.x, at.get(a)!.y - at.get(b)!.y);
  const cands = board.chaserStarts;
  if (chaserCount > cands.length) throw new Error('追跡者の開始候補が足りません。');

  // 距離は最初に1回だけ計算しておく
  const dc = cands.map((a) => cands.map((b) => dist(a, b)));
  const df = cands.map((a) => dist(a, fugitive));

  const scored: { set: number[]; score: number }[] = [];
  const cur: number[] = []; // 候補の番号
  // 追加するたびに「追跡者どうしの最短距離」「逃走者との最短距離」を更新していくので、各組の評価は一瞬で済む
  const walk = (from: number, pairMin: number, fugMin: number): void => {
    if (cur.length === chaserCount) {
      scored.push({ set: cur.map((i) => cands[i]), score: Math.min(pairMin, rules.spawnFugitiveWeight * fugMin) });
      return;
    }
    for (let i = from; i < cands.length; i++) {
      let pm = pairMin;
      for (const j of cur) pm = Math.min(pm, dc[i][j]);
      cur.push(i);
      walk(i + 1, pm, Math.min(fugMin, df[i]));
      cur.pop();
    }
  };
  walk(0, Infinity, Infinity);

  const best = Math.max(...scored.map((s) => s.score));
  const good = scored.filter((s) => s.score >= best * rules.spawnTolerance);
  return { fugitive, chasers: shuffle(pick(good, rng).set, rng) };
}
