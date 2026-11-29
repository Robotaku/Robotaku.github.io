/**
 * テストで共通に使う道具。
 *
 *  walk             … Bot同士で最後まで進め、手を指す前の各局面でコールバックを呼ぶ
 *  withOtherSecrets … 逃走者の秘密(位置・チケット・2×・軌跡)だけを書き換えた局面を作る
 *
 * 秘密の検査は「公開情報が同じで秘密だけ違う2局面」を比べるので、どのテストもこの2つを使う。
 */
import { chooseMove } from '../src/game/bot';
import { applyMove, createGame } from '../src/game/rules';
import { type Rng, mulberry32 } from '../src/game/rng';
import type { Board, GameState, SeatConfig } from '../src/game/types';

/**
 * 逃走者の秘密(位置・チケット・2×・軌跡)だけを、別の値に書き換えた局面。
 * variant は既存のテストの書き換え方をそのまま残すためのもの(乱数の使い方も含めて変えない):
 *  ・'any'      … チケットは0〜8、2×は0〜3(secrecy.test.ts)
 *  ・'canMove'  … タクシーは1以上(逃走者が必ず動ける)、2×は元より1枚多い(view.test.ts)
 */
export function withOtherSecrets(board: Board, g: GameState, rng: Rng, variant: 'any' | 'canMove' = 'any'): GameState {
  const h = structuredClone(g);
  const taken = new Set(h.players.slice(1).map((p) => p.pos));
  const choices = board.stations.map((s) => s.id).filter((id) => !taken.has(id) && id !== g.players[0].pos);
  h.players[0].pos = choices[Math.floor(rng() * choices.length)];
  if (variant === 'any') {
    h.players[0].tickets = { taxi: Math.floor(rng() * 9), bus: Math.floor(rng() * 9), metro: Math.floor(rng() * 9), black: Math.floor(rng() * 9) };
    h.players[0].doubleCards = Math.floor(rng() * 4);
  } else {
    h.players[0].tickets = { taxi: 1 + Math.floor(rng() * 9), bus: Math.floor(rng() * 9), metro: Math.floor(rng() * 9), black: Math.floor(rng() * 9) };
    h.players[0].doubleCards = g.players[0].doubleCards + 1;
  }
  h.fugitiveTrail = [h.players[0].pos, h.players[0].pos, h.players[0].pos];
  return h;
}

/** Bot同士で最後まで進め、手を指す前の各局面で cb を呼ぶ(席が人間でもBotの手で進める)。指した手数を返す */
export function walk(board: Board, seed: number, seats: readonly SeatConfig[], cb: (g: GameState, rng: Rng) => void): number {
  const rng = mulberry32(seed);
  let g = createGame(board, seats, rng);
  let count = 0;
  while (!g.winner && count < 200) {
    cb(g, mulberry32(seed * 31 + count));
    g = applyMove(g, board, chooseMove(g, board, rng));
    count++;
  }
  return count;
}
