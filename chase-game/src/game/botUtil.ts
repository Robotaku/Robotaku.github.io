/** Botで共通して使う小さな部品。 */
import { type Rng, pick } from './rng';

/** チケットの残りが少ない手段ほど大きくなる、使うことへの小さな減点 */
export function ticketCost(remaining: number): number {
  return 0.3 / Math.max(1, remaining);
}

/** 点数が最大の手を選ぶ。同点のときは乱数で選ぶ。 */
export function argBest<T>(items: T[], score: (t: T) => number, rng: Rng): T {
  let best = -Infinity;
  let bests: T[] = [];
  for (const it of items) {
    const sc = score(it);
    if (sc > best + 1e-9) {
      best = sc;
      bests = [it];
    } else if (Math.abs(sc - best) <= 1e-9) bests.push(it);
  }
  return pick(bests, rng);
}
