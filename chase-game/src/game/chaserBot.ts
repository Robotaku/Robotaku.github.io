/**
 * 追跡者Bot。公開情報(publicState)だけを使い、逃走者がいそうな駅を全員で分担して抑えにいく。
 *
 * 評価(小さいほど良い):
 *   ・候補の各駅への「追跡者全員のうち最も近い人」の距離(重みつき平均) … 全員で網を張れているか
 *   ・自分自身の距離(pull) … 他の追跡者のほうが近いとき、同点でランダムに動くのを防ぐ
 *   ・逃走者の次の一手で攻撃できる確率(capture) … 逃走者のチケット残りを推定して使う
 *   ・チケットの節約・往復の抑制・手詰まり回避
 * まだ動いていない追跡者どうしは、共同計画(joint)で「これから動く先」を見込んで分担する。
 */
import { distanceMatrix } from './distance';
import { fugitiveStationWeights, inferFugitiveTickets } from './inference';
import { adjacency, legalMoves } from './rules';
import { argBest, ticketCost } from './botUtil';
import { type Rng, pick } from './rng';
import type { Board, GameState, Move, TicketKind, Tickets } from './types';

/** 追跡者Botの調整値。0/false なら、対応する工夫を使わない */
export interface ChaserTuning {
  /** 自分自身が候補の駅へ近づく項の重み。0だと「他の追跡者のほうが近い」とき動きが同点になりランダムに動く */
  pull: number;
  /** 直前にいた駅へ戻る手の減点(往復の抑制) */
  backtrack: number;
  /** 動けなくなる(使えるチケットで出られない)駅への移動を避ける */
  mobility: boolean;
  /** 候補を「そこにいる経路の多さ」で重みづけする(false なら全候補を同じ重みで扱う) */
  weighted: boolean;
  /** 共同計画の反復回数。0なら、他の追跡者は今の位置のままとして単独で決める */
  joint: number;
  /** 逃走者の次の一手を攻撃できる確率を重視する度合い。0なら使わない */
  capture: number;
}

/** 改善前の挙動(比較用) */
export const BASELINE_CHASER_TUNING: ChaserTuning = { pull: 0, backtrack: 0, mobility: false, weighted: false, joint: 0, capture: 0 };
/** 標準(ふつう)。計測の根拠は README の「追跡者Botの改善」を参照 */
export const CHASER_TUNING: ChaserTuning = { pull: 0.25, backtrack: 0.4, mobility: true, weighted: false, joint: 0, capture: 0 };
/**
 * つよい: 逃走者のチケット推定による攻撃確率(capture)と、追跡者どうしの共同計画(joint)を使う。
 * 計測(Bot同士・各120戦)では、ふつうより大きく強く、かんたん/ふつう/先読みありの3種類の逃走者のどれに対しても有利だった。
 * 経路の重みづけ(weighted)は、「逃走者がランダムに動く」という仮定が実際の逃走者と合わず、
 * 2人追跡で悪化したので使っていない(機能は残してある)。
 */
export const HARD_CHASER_TUNING: ChaserTuning = { pull: 0.25, backtrack: 0.4, mobility: true, weighted: false, joint: 2, capture: 6 };

export function chaserMove(pub: GameState, board: Board, rng: Rng, tuning: ChaserTuning = CHASER_TUNING): Move {
  const me = pub.turn;
  const player = pub.players[me];
  const myLegal = legalMoves(pub, board, me);
  const easy = player.difficulty === 'easy';
  if (easy && rng() < 0.3) return pick(myLegal, rng);

  const dist = distanceMatrix(board);
  const adj = adjacency(board);
  const W = fugitiveStationWeights(pub, board);
  const S = [...W.keys()];
  const w = S.map((s) => (tuning.weighted ? (W.get(s) as number) : 1 / S.length)); // 駅Sごとの重み
  const wOf = new Map(S.map((s, i) => [s, w[i]]));

  // 追跡者(players の 1..n)。cur=いまの位置、tk=チケット
  const n = pub.players.length - 1;
  const cur: number[] = [];
  const tk: Tickets[] = [];
  for (let j = 1; j <= n; j++) {
    cur[j] = pub.players[j].pos;
    tk[j] = pub.players[j].tickets;
  }
  const movers: number[] = []; // まだ動いていない追跡者(自分を含む)
  for (let j = me; j <= n; j++) movers.push(j);
  const planners = tuning.joint > 0 ? movers : [me];

  // 各追跡者の直前の駅(往復の検出用)
  const prev: number[] = [];
  for (let j = 1; j <= n; j++) {
    const hist = [pub.chaserStart[j - 1], ...pub.chaserMoves.filter((m) => m.player === j).map((m) => m.to)];
    prev[j] = hist.length >= 2 ? hist[hist.length - 2] : -1;
  }

  // 逃走者の次の一手の行き先(推定チケットで行ける駅)。攻撃確率の計算に使う
  const nextDests: number[][] = [];
  if (tuning.capture > 0) {
    const { tickets } = inferFugitiveTickets(pub);
    for (const s of S) {
      const d = new Set<number>();
      for (const e of adj[s]) {
        if (tickets.black > 0 || (e.mode !== 'ferry' && tickets[e.mode] > 0)) d.add(e.to);
      }
      nextDests.push([...d]);
    }
  }
  const reachCache = new Map<number, Set<number>>();
  /** 追跡者jがu駅にいるとき、次の手番で行ける駅(チケットが残っている手段のみ) */
  const reach = (j: number, u: number): Set<number> => {
    const key = j * 1000 + u;
    let r = reachCache.get(key);
    if (!r) {
      r = new Set(adj[u].filter((e) => e.mode !== 'ferry' && tk[j][e.mode] > 0).map((e) => e.to));
      reachCache.set(key, r);
    }
    return r;
  };

  /** 配置 P(追跡者j → 駅)の全体評価。小さいほど良い */
  const arrangementCost = (P: number[]): number => {
    const stations = [] as number[];
    for (let j = 1; j <= n; j++) stations.push(P[j]);
    let cover = 0;
    for (let i = 0; i < S.length; i++) {
      let best = Infinity;
      for (const c of stations) best = Math.min(best, dist[c][S[i]]);
      cover += w[i] * best;
    }
    let cost = cover;
    if (tuning.pull > 0) {
      let own = 0;
      for (const j of planners) for (let i = 0; i < S.length; i++) own += w[i] * dist[P[j]][S[i]];
      cost += (tuning.pull * own) / planners.length;
    }
    if (tuning.capture > 0) {
      // 逃走者が次に動いた先を、追跡者のだれかが攻撃できる確率(追跡者がいる駅へは逃走者は行けない)
      const occupied = new Set(stations);
      let covered = 0;
      for (let i = 0; i < S.length; i++) {
        const dests = nextDests[i].filter((t) => !occupied.has(t));
        if (!dests.length) continue;
        let hit = 0;
        for (const t of dests) {
          for (let j = 1; j <= n; j++) {
            if (reach(j, P[j]).has(t)) {
              hit++;
              break;
            }
          }
        }
        covered += (w[i] * hit) / dests.length;
      }
      cost -= tuning.capture * covered;
    }
    return cost;
  };

  /** 追跡者jがこの手を指すことそのものの減点(チケット・往復・手詰まり・いまいる駅を当てる見込み) */
  const moveCost = (j: number, m: Move, P: number[]): number => {
    let c = ticketCost(tk[j][m.mode]);
    if (m.to === prev[j]) c += tuning.backtrack;
    if (tuning.mobility) {
      const left = { ...tk[j], [m.mode]: tk[j][m.mode] - 1 };
      const others = new Set<number>();
      for (let o = 1; o <= n; o++) if (o !== j) others.add(P[o]);
      const exits = new Set(
        adj[m.to].filter((e) => e.mode !== 'ferry' && left[e.mode as TicketKind] > 0 && !others.has(e.to)).map((e) => e.to),
      ).size;
      c += exits === 0 ? 6 : exits === 1 ? 1.5 : 0;
    }
    const here = wOf.get(m.to);
    if (here !== undefined) c -= tuning.weighted ? 0.5 + 3 * here : 0.5; // ちょうど逃走者のいる駅かもしれない
    return c;
  };

  /** 追跡者jが動ける手(動く前の位置から。他の追跡者がいる駅へは行けない) */
  const movesOf = (j: number, P: number[]): Move[] => {
    if (j === me) return myLegal;
    const blocked = new Set<number>();
    for (let o = 1; o <= n; o++) if (o !== j) blocked.add(o < me ? cur[o] : P[o]);
    const out: Move[] = [];
    const seen = new Set<string>();
    for (const e of adj[cur[j]]) {
      if (e.mode === 'ferry' || tk[j][e.mode] <= 0 || blocked.has(e.to)) continue;
      const key = `${e.to}:${e.mode}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ to: e.to, mode: e.mode });
    }
    return out;
  };

  // 共同計画(座標降下法): 動く順に、他の追跡者の「計画上の位置」を見込んで最良の手を選び直す
  const P = cur.slice();
  const sweeps = tuning.joint > 0 ? tuning.joint : 1;
  const noise = easy ? () => rng() * 1.5 : () => 0;
  for (let sweep = 0; sweep < sweeps; sweep++) {
    for (const j of planners) {
      const moves = movesOf(j, P);
      if (!moves.length) continue;
      let bestCost = Infinity;
      let bestTo = P[j];
      for (const m of moves) {
        const old = P[j];
        P[j] = m.to;
        const cost = arrangementCost(P) + moveCost(j, m, P);
        P[j] = old;
        if (cost < bestCost - 1e-9) {
          bestCost = cost;
          bestTo = m.to;
        }
      }
      P[j] = bestTo;
    }
  }
  // 自分の手: 他の追跡者を計画上の位置に置いたうえで、同点なら乱数で選ぶ
  const score = (m: Move): number => {
    const old = P[me];
    P[me] = m.to;
    const cost = arrangementCost(P) + moveCost(me, m, P) + noise();
    P[me] = old;
    return -cost;
  };
  return argBest(myLegal, score, rng);
}
