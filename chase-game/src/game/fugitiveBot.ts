/**
 * 逃走者Bot。追跡者から遠く、捕まりにくい駅へ逃げる。
 * ブラックチケットと2×カードは、危ないときだけ使う。
 */
import { CHASER_TUNING, chaserMove } from './chaserBot';
import type { ChaserTuning } from './chaserBot';
import { distanceMatrix } from './distance';
import { argBest, ticketCost } from './botUtil';
import { adjacency, applyMove, canDouble, legalMoves, publicState } from './rules';
import { type Rng, mulberry32, pick } from './rng';
import type { Board, GameState, Move, Tickets } from './types';

/**
 * 逃走者Bot: 追跡者から最も遠く、捕まりにくい駅へ。公開直後は直前の公開位置から離れる。
 *
 * ブラックチケット: 手段を隠せる貴重な1枚。追跡者が近い・公開直後など、推理を撹乱したいときだけ使う。
 * 2×カード: 追跡者が近いときに、2手連続で動いたほうが明らかに安全なら使う。
 */
/** 逃走者Botの調整値 */
export interface FugitiveTuning {
  /** 上位の候補手について、追跡者の標準的な動きを想定して1ラウンド先まで試す(捕まる/囲まれる手を避ける) */
  lookahead: boolean;
  /** 試す候補手の数 */
  topK: number;
  /** 先読みで、追跡者がどう動くと想定するか */
  model: ChaserTuning;
}
/** ふつう: 先読みあり。追跡者は「ふつう」の強さと想定する */
export const FUGITIVE_TUNING: FugitiveTuning = { lookahead: true, topK: 6, model: CHASER_TUNING };
/*
 * 「つよい」逃走者は用意していない: 候補を多めに試し、追跡者も「つよい」と想定して先読みする案を測ったが、
 * ふつうと差がなかった(追跡者2人・ふつう: 54% 対 54%、3人: 22% 対 20%。各100戦)。
 */

/** 逃走者Botの調整値。難易度「つよい」はふつうと同じ(かんたんは fugitiveMove の中で先読みしない) */
function tuningFor(_state: GameState): FugitiveTuning {
  return FUGITIVE_TUNING;
}

export function fugitiveMove(state: GameState, board: Board, rng: Rng, tuning: FugitiveTuning = tuningFor(state)): Move {
  const idx = state.turn;
  const me = state.players[idx];
  const legal = legalMoves(state, board, idx);
  const easy = me.difficulty === 'easy';
  const dist = distanceMatrix(board);
  const adj = adjacency(board);
  const chasers = state.players.filter((p) => p.role === 'chaser');
  // 直前の手が公開手数だったか(=追跡者が位置を知っている)
  const justRevealed = state.lastReveal !== null && state.lastReveal.round === state.log.length;

  const danger = (to: number): number =>
    chasers.filter((c) => adj[c.pos].some((e) => e.mode !== 'ferry' && e.to === to && c.tickets[e.mode] > 0)).length;
  const nearest = (pos: number): number => Math.min(...chasers.map((c) => dist[c.pos][pos]));

  /** 行き先そのものの良さ */
  const destScore = (to: number): number => {
    const ds = chasers.map((c) => dist[c.pos][to]);
    const minD = Math.min(...ds);
    const avgD = ds.reduce((a, b) => a + b, 0) / ds.length;
    const mobility = new Set(adj[to].map((e) => e.to)).size;
    let sc = 10 * minD + avgD + 0.8 * mobility - 1000 * danger(to);
    // 逃げ道: バス・地下鉄で大きく動ける駅(チケットが残っているもの)は、追跡者から離れているときに価値がある
    if (minD >= 2) {
      const jumps = new Set(
        adj[to].filter((e) => (e.mode === 'bus' || e.mode === 'metro') && me.tickets[e.mode] > 0).map((e) => e.to),
      ).size;
      sc += ESCAPE_WEIGHT * Math.min(jumps, 4);
    }
    if (state.lastReveal) sc += (justRevealed ? 4 : 0.3) * dist[state.lastReveal.pos][to];
    return sc;
  };
  /** どのチケットで行くかの良さ(ブラックは温存、通常券は豊富なものを優先) */
  const ticketScore = (mode: Move['mode'], tickets: Tickets, from: number, to?: number): number => {
    if (mode === 'black') {
      const near = nearest(from);
      const need = (justRevealed ? 5 : 0) + (near <= 2 ? 5 : near <= 3 ? 2 : 0);
      // 船は追跡者が使えない近道。タクシー・バス・鉄道で行くより2手以上遠い所へ着けるなら、黒券を使う価値が上がる
      const isFerry = to !== undefined && adj[from].some((e) => e.mode === 'ferry' && e.to === to);
      const ferryGain = isFerry ? FERRY_WEIGHT * Math.max(0, dist[from][to!] - 1) : 0;
      return need + ferryGain - 4;
    }
    return 0.4 * tickets[mode] - 3 * ticketCost(tickets[mode]);
  };
  /**
   * その手のあと、残りのチケットで次に動ける駅の数による減点。
   * タクシー専用の駅でタクシー券が尽きると動けなくなり、負けてしまう(追跡者が使った地下鉄・バス券が
   * 渡ってきても、その駅では使えない)。0なら大きく、1つだけでも少し減点する。
   */
  const occupied = new Set(chasers.map((c) => c.pos));
  const exitPenalty = (to: number, left: Tickets): number => {
    const exits = new Set(
      adj[to]
        .filter((e) => !occupied.has(e.to) && (left.black > 0 || (e.mode !== 'ferry' && left[e.mode] > 0)))
        .map((e) => e.to),
    ).size;
    return exits === 0 ? -60 : exits === 1 ? -6 : 0;
  };
  const after = (t: Tickets, mode: Move['mode']): Tickets => ({ ...t, [mode]: t[mode] - 1 });
  const moveScore = (m: Move): number =>
    destScore(m.to) + ticketScore(m.mode, me.tickets, me.pos, m.to) + exitPenalty(m.to, after(me.tickets, m.mode));

  const safe = legal.filter((m) => danger(m.to) === 0);
  if (easy && rng() < 0.4) return pick(safe.length ? safe : legal, rng);

  const noise = (m: Move): number => moveScore(m) + (easy ? rng() * 8 : 0);
  let single = argBest(legal, noise, rng);

  // 先読み: 静的な点数の上位をいくつか選び、追跡者の標準的な動き(chaserMove)を想定して1ラウンド進め、
  // 捕まった/囲まれた手を避ける。無事なら、その後の状況(追跡者との距離・逃げ道)も点数に加える。
  if (tuning.lookahead && !easy && legal.length > 1) {
    const ranked = [...legal].sort((a, b) => moveScore(b) - moveScore(a)).slice(0, tuning.topK);
    let bestVal = -Infinity;
    for (const m of ranked) {
      let worst = Infinity;
      for (let k = 0; k < 2; k++) {
        let s2 = applyMove(state, board, m);
        let guard = 0;
        while (!s2.winner && s2.turn !== 0 && guard++ < 10) {
          s2 = applyMove(s2, board, chaserMove(publicState(s2), board, mulberry32(1000 + k * 77 + guard), tuning.model));
        }
        let val: number;
        if (s2.winner === 'chaser') val = -1000;
        else if (s2.winner === 'fugitive') val = 500;
        else {
          const me2 = s2.players[0];
          const chasers2 = s2.players.filter((p) => p.role === 'chaser');
          const minD2 = Math.min(...chasers2.map((c) => dist[c.pos][me2.pos]));
          const occ2 = new Set(chasers2.map((c) => c.pos));
          const exits2 = new Set(
            adj[me2.pos].filter((e) => !occ2.has(e.to) && (me2.tickets.black > 0 || (e.mode !== 'ferry' && me2.tickets[e.mode] > 0))).map((e) => e.to),
          ).size;
          val = 6 * minD2 + 1.5 * Math.min(exits2, 6);
        }
        worst = Math.min(worst, val);
      }
      const total = worst + 0.15 * moveScore(m);
      if (total > bestVal) {
        bestVal = total;
        single = m;
      }
    }
  }

  // 2×カード: 追跡者が近い/公開直後に、2手連続のほうが明らかに良いときだけ
  if (canDouble(state) && (!easy || rng() < 0.3)) {
    const near = nearest(me.pos);
    if (near <= 2 || (justRevealed && near <= 4)) {
      let bestPlan = -Infinity;
      let bestFirst: Move | null = null;
      for (const m1 of legal) {
        const tmp = structuredClone(state);
        tmp.players[idx].pos = m1.to;
        tmp.players[idx].tickets[m1.mode] -= 1;
        const first = ticketScore(m1.mode, me.tickets, me.pos, m1.to);
        for (const m2 of legalMoves(tmp, board, idx)) {
          const plan =
            destScore(m2.to) + first + ticketScore(m2.mode, tmp.players[idx].tickets, m1.to, m2.to) +
            exitPenalty(m2.to, after(tmp.players[idx].tickets, m2.mode)) - DOUBLE_CARD_COST;
          if (plan > bestPlan) {
            bestPlan = plan;
            bestFirst = m1;
          }
        }
      }
      if (bestFirst && bestPlan > moveScore(single) + DOUBLE_MARGIN) return { ...bestFirst, double: true };
    }
  }
  return single;
}

/** バス・地下鉄で動ける駅への加点(1本あたり) */
const ESCAPE_WEIGHT = 2.5;

/** 船で近道できる手数(通常の移動との差)あたりの加点 */
const FERRY_WEIGHT = 2;

/** 2×カードは貴重なので、使う手の点数から引く値と、単手より良いと認める差 */
const DOUBLE_CARD_COST = 6;
const DOUBLE_MARGIN = 4;
