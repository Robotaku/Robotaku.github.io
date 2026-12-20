import { applyMove, count, flipsFor, legalMoves, N, other, winner } from './rules';
import type { Cell, GameState, Player } from './rules';

export type BotLevel = 'easy' | 'normal' | 'hard';

/** 角は強く、角の隣(X・C)は弱い、という定番の位置評価 */
const WEIGHTS: number[] = [
  100, -20, 10, 5, 5, 10, -20, 100,
  -20, -50, -2, -2, -2, -2, -50, -20,
  10, -2, 1, 1, 1, 1, -2, 10,
  5, -2, 1, 0, 0, 1, -2, 5,
  5, -2, 1, 0, 0, 1, -2, 5,
  10, -2, 1, 1, 1, 1, -2, 10,
  -20, -50, -2, -2, -2, -2, -50, -20,
  100, -20, 10, 5, 5, 10, -20, 100,
];

function evaluate(board: readonly Cell[], me: Player): number {
  let score = 0;
  for (let i = 0; i < N * N; i++) {
    if (board[i] === me) score += WEIGHTS[i];
    else if (board[i] !== 0) score -= WEIGHTS[i];
  }
  const mobility = legalMoves(board, me).length - legalMoves(board, other(me)).length;
  return score + mobility * 5;
}

function search(state: GameState, depth: number, alpha: number, beta: number, me: Player): number {
  if (state.finished) {
    const w = winner(state.board);
    const { black, white } = count(state.board);
    const diff = me === 1 ? black - white : white - black;
    return w === 0 ? 0 : (w === me ? 1 : -1) * (10000 + Math.abs(diff));
  }
  if (depth === 0) return evaluate(state.board, me);
  const moves = legalMoves(state.board, state.current);
  const maximizing = state.current === me;
  let best = maximizing ? -Infinity : Infinity;
  for (const m of moves) {
    const v = search(applyMove(state, m), depth - 1, alpha, beta, me);
    if (maximizing) {
      best = Math.max(best, v);
      alpha = Math.max(alpha, v);
    } else {
      best = Math.min(best, v);
      beta = Math.min(beta, v);
    }
    if (beta <= alpha) break;
  }
  return best;
}

/** 現在の手番のBotが打つマスを返す(打てるマスがあることが前提) */
export function chooseMove(
  state: GameState,
  level: BotLevel,
  rand: () => number = Math.random,
): number {
  const moves = legalMoves(state.board, state.current);
  if (moves.length === 0) throw new Error('no legal move');
  if (level === 'easy') return moves[Math.floor(rand() * moves.length)];
  const me = state.current;
  const depth = level === 'hard' ? 4 : 1;
  let best = moves[0];
  let bestScore = -Infinity;
  for (const m of moves) {
    // normal は「裏返す枚数が多すぎる手」をわずかに避けるため、同点は枚数の少ない方
    const s =
      search(applyMove(state, m), depth - 1, -Infinity, Infinity, me) -
      (level === 'normal' ? flipsFor(state.board, m, me).length * 0.1 : 0);
    if (s > bestScore) {
      bestScore = s;
      best = m;
    }
  }
  return best;
}
