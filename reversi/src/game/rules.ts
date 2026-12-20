/** 0=空, 1=黒, 2=白。黒が先手。 */
export type Cell = 0 | 1 | 2;
export type Player = 1 | 2;
export const N = 8;

export interface GameState {
  board: Cell[];
  current: Player;
  finished: boolean;
  /** 直前に打たれたマス(なければ -1) */
  last: number;
  /** 直前の手番がパスされたプレイヤー(なければ 0) */
  passed: 0 | Player;
}

const DIRS: Array<[number, number]> = [
  [-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1],
];

export const other = (p: Player): Player => (p === 1 ? 2 : 1);

export function initialState(): GameState {
  const board: Cell[] = new Array(N * N).fill(0);
  board[3 * N + 3] = 2;
  board[3 * N + 4] = 1;
  board[4 * N + 3] = 1;
  board[4 * N + 4] = 2;
  return { board, current: 1, finished: false, last: -1, passed: 0 };
}

/** idx に player が打ったとき、裏返るマスの一覧(打てなければ空) */
export function flipsFor(board: readonly Cell[], idx: number, player: Player): number[] {
  if (idx < 0 || idx >= N * N || board[idx] !== 0) return [];
  const r0 = Math.floor(idx / N);
  const c0 = idx % N;
  const result: number[] = [];
  for (const [dr, dc] of DIRS) {
    const line: number[] = [];
    let r = r0 + dr;
    let c = c0 + dc;
    while (r >= 0 && r < N && c >= 0 && c < N && board[r * N + c] === other(player)) {
      line.push(r * N + c);
      r += dr;
      c += dc;
    }
    if (line.length > 0 && r >= 0 && r < N && c >= 0 && c < N && board[r * N + c] === player) {
      result.push(...line);
    }
  }
  return result;
}

export function legalMoves(board: readonly Cell[], player: Player): number[] {
  const moves: number[] = [];
  for (let i = 0; i < N * N; i++) {
    if (flipsFor(board, i, player).length > 0) moves.push(i);
  }
  return moves;
}

export function count(board: readonly Cell[]): { black: number; white: number } {
  let black = 0;
  let white = 0;
  for (const c of board) {
    if (c === 1) black++;
    else if (c === 2) white++;
  }
  return { black, white };
}

/** 1手打つ。打てない手は例外。相手が打てなければ自動でパスし、双方打てなければ終了。 */
export function applyMove(state: GameState, idx: number): GameState {
  const flips = flipsFor(state.board, idx, state.current);
  if (state.finished || flips.length === 0) throw new Error('illegal move');
  const board = state.board.slice();
  board[idx] = state.current;
  for (const f of flips) board[f] = state.current;
  const opp = other(state.current);
  if (legalMoves(board, opp).length > 0) {
    return { board, current: opp, finished: false, last: idx, passed: 0 };
  }
  if (legalMoves(board, state.current).length > 0) {
    return { board, current: state.current, finished: false, last: idx, passed: opp };
  }
  return { board, current: opp, finished: true, last: idx, passed: 0 };
}

/** 勝者(引き分けは 0) */
export function winner(board: readonly Cell[]): 0 | Player {
  const { black, white } = count(board);
  return black === white ? 0 : black > white ? 1 : 2;
}
