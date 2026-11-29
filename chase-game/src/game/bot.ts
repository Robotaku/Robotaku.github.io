/**
 * Bot(CPU)の入口。UIに依存しない純粋な関数。
 *
 *   chooseMove … 手番のBotが指す手を返す(これを呼ぶだけでよい)
 *
 * 中身は役割ごとに分かれている:
 *   chaserBot.ts   … 追跡者Bot(分担して網を張る・共同計画)
 *   fugitiveBot.ts … 逃走者Bot(逃げ道・先読み)
 *   inference.ts   … 公開情報からの推理(可能性のある駅・確からしさ・逃走者のチケット)
 *   distance.ts    … 駅同士の最短距離
 */
import { CHASER_TUNING, HARD_CHASER_TUNING, chaserMove } from './chaserBot';
import { fugitiveMove } from './fugitiveBot';
import { publicState } from './rules';
import type { Rng } from './rng';
import type { Board, GameState, Move } from './types';

export * from './chaserBot';
export * from './fugitiveBot';
export * from './inference';
export * from './distance';

/** 現在の手番のBotが指す手を返す。追跡者は必ず publicState 経由で判断する。 */
export function chooseMove(state: GameState, board: Board, rng: Rng): Move {
  const p = state.players[state.turn];
  if (p.role === 'fugitive') return fugitiveMove(state, board, rng);
  const tuning = p.difficulty === 'hard' ? HARD_CHASER_TUNING : CHASER_TUNING;
  return chaserMove(publicState(state), board, rng, tuning);
}
