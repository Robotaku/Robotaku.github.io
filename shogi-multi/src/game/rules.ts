import type { Board, GameState, Kind, Move, Piece, Pos, Seat, Settings } from './types';

export const SIZE = 9;
/** 各席がこの手数を指したら点数判定 */
export const MOVES_PER_SEAT = 50;
export const VALUE: Record<Kind, number> = { K: 0, R: 5, G: 3, S: 3, P: 1 };

/** 席ごとの「前」F と「右」R(盤上の [行, 列] の増分) */
const DIRS: Record<Seat, { F: Pos; R: Pos; edge: Pos }> = {
  0: { F: [-1, 0], R: [0, 1], edge: [8, 4] },
  1: { F: [0, 1], R: [1, 0], edge: [4, 0] },
  2: { F: [1, 0], R: [0, -1], edge: [0, 4] },
  3: { F: [0, -1], R: [-1, 0], edge: [4, 8] },
};

type Step = readonly [number, number]; // (前, 右)
const KING: Step[] = [[1, -1], [1, 0], [1, 1], [0, -1], [0, 1], [-1, -1], [-1, 0], [-1, 1]];
const GOLD: Step[] = [[1, -1], [1, 0], [1, 1], [0, -1], [0, 1], [-1, 0]];
const SILVER: Step[] = [[1, -1], [1, 0], [1, 1], [-1, -1], [-1, 1]];
const PAWN: Step[] = [[1, 0]];
const ROOK_DIRS: Step[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const STEPS: Record<Exclude<Kind, 'R'>, Step[]> = { K: KING, G: GOLD, S: SILVER, P: PAWN };

const inside = (r: number, c: number) => r >= 0 && r < SIZE && c >= 0 && c < SIZE;
const delta = (seat: Seat, [f, x]: Step): [number, number] => {
  const { F, R } = DIRS[seat];
  return [f * F[0] + x * R[0], f * F[1] + x * R[1]];
};

export function initialBoard(seats: readonly Seat[]): Board {
  const board: Board = Array.from({ length: SIZE }, () => Array<Piece | null>(SIZE).fill(null));
  // 左右対称の配置(自分から見て左から右)。非対称だと3人戦で席ごとの有利不利が出た
  const back: Kind[] = ['S', 'G', 'K', 'G', 'S'];
  const normalFront: Kind[] = ['P', 'P', 'R', 'P', 'P'];
  for (const seat of seats) {
    const { F, R, edge } = DIRS[seat];
    // 3人戦の「下」席は、2人の隣に座る有利さを補うため飛なし(歩で埋める)。Bot対局で調整した
    const front: Kind[] = seats.length === 3 && seat === 0 ? ['P', 'P', 'P', 'P', 'P'] : normalFront;
    for (let k = 0; k < 5; k++) {
      const x = k - 2;
      board[edge[0] + x * R[0]][edge[1] + x * R[1]] = { kind: back[k], owner: seat };
      board[edge[0] + F[0] + x * R[0]][edge[1] + F[1] + x * R[1]] = { kind: front[k], owner: seat };
    }
  }
  return board;
}

export function movesFrom(board: Board, r: number, c: number): Move[] {
  const p = board[r][c];
  if (!p) return [];
  const out: Move[] = [];
  const from: Pos = [r, c];
  const add = (nr: number, nc: number): boolean => {
    if (!inside(nr, nc)) return false;
    const t = board[nr][nc];
    if (t && t.owner === p.owner) return false;
    out.push({ from, to: [nr, nc] });
    return !t; // 相手の駒を取ったらそこで止まる
  };
  if (p.kind === 'R') {
    for (const d of ROOK_DIRS) {
      const [dr, dc] = delta(p.owner, d);
      for (let i = 1; i < SIZE && add(r + dr * i, c + dc * i); i++);
    }
  } else {
    for (const s of STEPS[p.kind]) {
      const [dr, dc] = delta(p.owner, s);
      add(r + dr, c + dc);
    }
  }
  return out;
}

export function legalMoves(board: Board, seat: Seat): Move[] {
  const out: Move[] = [];
  for (let r = 0; r < SIZE; r++)
    for (let c = 0; c < SIZE; c++)
      if (board[r][c]?.owner === seat) out.push(...movesFrom(board, r, c));
  return out;
}

/** その席の王が、他の席の次の一手で取られうるか */
export function kingThreatened(board: Board, seat: Seat): boolean {
  for (let r = 0; r < SIZE; r++)
    for (let c = 0; c < SIZE; c++) {
      const p = board[r][c];
      if (!p || p.owner === seat) continue;
      for (const m of movesFrom(board, r, c)) {
        const t = board[m.to[0]][m.to[1]];
        if (t && t.owner === seat && t.kind === 'K') return true;
      }
    }
  return false;
}

export function seatsFor(count: 3 | 4): Seat[] {
  return count === 4 ? [0, 1, 2, 3] : [0, 1, 3];
}

export function createGame(settings: Settings, random: () => number = Math.random): GameState {
  const seats = seatsFor(settings.count);
  const players = settings.players.slice(0, settings.count).map((p) => ({ ...p }));
  if (settings.shuffle) {
    for (let i = players.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [players[i], players[j]] = [players[j], players[i]];
    }
  }
  const state: GameState = {
    board: initialBoard(seats),
    seats,
    players,
    turn: 0,
    scores: [0, 0, 0, 0],
    moves: 0,
    lastMove: null,
    finished: false,
    reason: null,
    winners: [],
  };
  return state;
}

export const currentSeat = (s: GameState): Seat => s.seats[s.turn];

export function isLegal(s: GameState, m: Move): boolean {
  const p = s.board[m.from[0]][m.from[1]];
  if (!p || p.owner !== currentSeat(s)) return false;
  return movesFrom(s.board, m.from[0], m.from[1]).some(
    (x) => x.to[0] === m.to[0] && x.to[1] === m.to[1],
  );
}

function topScorers(s: GameState): Seat[] {
  const best = Math.max(...s.seats.map((x) => s.scores[x]));
  const top = s.seats.filter((x) => s.scores[x] === best);
  return top.length === 1 ? top : []; // 同点首位は引き分け(勝者なし)
}

/** 手を指して新しい状態を返す(元の状態は変えない)。違法手なら Error */
export function applyMove(s: GameState, m: Move): GameState {
  if (s.finished || !isLegal(s, m)) throw new Error('illegal move');
  const seat = currentSeat(s);
  const board = s.board.map((row) => row.slice());
  const piece = { ...board[m.from[0]][m.from[1]]! };
  const target = board[m.to[0]][m.to[1]];
  board[m.from[0]][m.from[1]] = null;
  // 歩は、1マス前が盤外になる位置に着いたら金になる
  if (piece.kind === 'P') {
    const [dr, dc] = delta(seat, [1, 0]);
    if (!inside(m.to[0] + dr, m.to[1] + dc)) {
      piece.kind = 'G';
      piece.promoted = true;
    }
  }
  board[m.to[0]][m.to[1]] = piece;
  const scores = s.scores.slice();
  if (target) scores[seat] += VALUE[target.kind];
  const next: GameState = { ...s, board, scores, moves: s.moves + 1, lastMove: m };

  if (target?.kind === 'K') {
    return { ...next, finished: true, reason: 'king', winners: [seat] };
  }
  if (next.moves >= MOVES_PER_SEAT * s.seats.length) {
    return { ...next, finished: true, reason: 'limit', winners: topScorers(next) };
  }
  // 次の席へ。合法手がない席は自動でパス。全員がパスなら点数判定
  const n = s.seats.length;
  for (let i = 1; i <= n; i++) {
    const idx = (s.turn + i) % n;
    if (legalMoves(board, s.seats[idx]).length > 0) return { ...next, turn: idx };
  }
  return { ...next, finished: true, reason: 'stall', winners: topScorers(next) };
}
