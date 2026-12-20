import { VALUE, applyMove, currentSeat, kingThreatened, legalMoves } from './rules';
import type { BotLevel, GameState, Move, Seat } from './types';

const valueAt = (s: GameState, m: Move) => {
  const t = s.board[m.to[0]][m.to[1]];
  return t ? (t.kind === 'K' ? 1000 : VALUE[t.kind]) : 0;
};
const pick = <T>(xs: T[], random: () => number): T => xs[Math.floor(random() * xs.length)];

/** 王を取れるなら取る。次に、最も価値の高い駒を取る手を選ぶ(同値ならランダム) */
function greedy(s: GameState, moves: Move[], random: () => number): Move {
  const best = Math.max(...moves.map((m) => valueAt(s, m)));
  return pick(moves.filter((m) => valueAt(s, m) === best), random);
}

function easy(s: GameState, moves: Move[], random: () => number): Move {
  const me = currentSeat(s);
  const king = moves.find((m) => valueAt(s, m) >= 1000);
  if (king) return king;
  if (kingThreatened(s.board, me) && random() < 0.5) {
    const safe = moves.filter((m) => !kingThreatened(applyMove(s, m).board, me));
    if (safe.length) return greedy(s, safe, random);
  }
  return greedy(s, moves, random);
}

/** 自分以外が1手ずつ貪欲に指すと仮定して先読みし、評価の最も高い手を選ぶ */
function normal(s: GameState, moves: Move[], random: () => number): Move {
  const me = currentSeat(s);
  let bestScore = -Infinity;
  let best: Move[] = [];
  for (const m of moves) {
    let t = applyMove(s, m);
    let score = 0;
    let steps = 0;
    while (!t.finished && currentSeat(t) !== me && steps++ < 4) {
      const opp = legalMoves(t.board, currentSeat(t));
      t = applyMove(t, greedy(t, opp, random));
    }
    if (t.finished && t.reason === 'king') {
      score = t.winners[0] === me ? 10000 : -10000;
    } else {
      const others = t.seats.filter((x) => x !== me);
      score = t.scores[me] - others.reduce<number>((a, x) => a + t.scores[x], 0) / others.length;
      if (kingThreatened(t.board, me)) score -= 4; // 王が狙われたまま
      score += progress(t, me) * 0.05;
    }
    score += random() * 0.01;
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = [m];
    } else if (Math.abs(score - bestScore) <= 1e-9) best.push(m);
  }
  return pick(best, random);
}

/** 王以外の駒が相手の王に近いほど高い(膠着を避けて攻めさせる) */
function progress(s: GameState, me: Seat): number {
  const kings: [number, number][] = [];
  const mine: [number, number][] = [];
  s.board.forEach((row, r) =>
    row.forEach((p, c) => {
      if (!p) return;
      if (p.kind === 'K' && p.owner !== me) kings.push([r, c]);
      else if (p.owner === me && p.kind !== 'K') mine.push([r, c]);
    }),
  );
  let total = 0;
  for (const [r, c] of mine) {
    const d = Math.min(...kings.map(([kr, kc]) => Math.abs(r - kr) + Math.abs(c - kc)), 16);
    total += 16 - d;
  }
  return total;
}

export function chooseMove(s: GameState, level: BotLevel, random: () => number = Math.random): Move {
  const moves = legalMoves(s.board, currentSeat(s));
  if (moves.length === 0) throw new Error('no moves');
  return level === 'easy' ? easy(s, moves, random) : normal(s, moves, random);
}
