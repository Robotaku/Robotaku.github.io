/**
 * ゲームの数値設定。ルールの「つまみ」はすべてここに集めてある。
 * 変更したら、Bot同士の対戦で勝率・終局理由の偏りがないかを確認し、
 * 画面のルール文(ui/rulesText.ts)とREADMEの数字も直すこと。
 */
import type { Board, RuleSet, Tickets } from './types';

/** 逃走者の移動記録の数。これを埋めたあと追跡者が動き終えれば逃走者の勝ち */
export const MAX_ROUNDS = 24;
/** 位置が公開される手数(2×カードの手も1手と数える) */
export const REVEAL_ROUNDS = [3, 8, 13, 18, 24];

/**
 * 追跡者1人あたりの最初のチケット。原作は タクシー10・バス8・地下鉄4。
 * タクシーだけ12にしている: この盤面は34/50駅がタクシー専用で、原作の10枚だと追跡者2人のとき
 * 約半数の対戦が「追跡者が全員動けない」で終わる(Bot同士の対戦で計測)。12枚なら約1割に収まる。
 * (追跡者Botが無駄に往復していた頃は、18枚にしないと券切れが続出していた)
 */
export const CHASER_TICKETS: Tickets = { taxi: 12, bus: 8, metro: 4, black: 0 };
/** 逃走者の最初のチケット(ブラックは人数で決まるので blackTicketsFor を使う) */
export const FUGITIVE_TICKETS: Tickets = { taxi: 6, bus: 4, metro: 3, black: 0 };

/** 追跡者が使い終えたチケットを逃走者に渡すか(原作のルール) */
export const TRANSFER_TICKETS = true;

/**
 * ブラックチケットの枚数。このアプリ独自の調整で、追跡者が2人以下なら1枚、3人以上なら人数分にしている。
 * (Ravensburger版の標準ルールは5枚。Bot同士の対戦で、枚数が多いと少人数で逃走者が有利になりすぎたため絞った)
 */
export function blackTicketsFor(chaserCount: number): number {
  return chaserCount <= 2 ? 1 : chaserCount;
}
/** 2×カードの枚数。このアプリ独自の調整で、2人以下は1枚(Ravensburger版の標準ルールは2枚) */
export function doubleCardsFor(chaserCount: number): number {
  return chaserCount <= 2 ? 1 : 2;
}

/**
 * 開始位置の散らばり(spawn.ts)。
 * ・TOLERANCE: 最も散らばった組の何割以上までを選択肢に入れるか(1に近いほど毎回ほぼ同じ配置になる)
 * ・FUGITIVE_WEIGHT: 追跡者と逃走者の開始候補★の距離をどれだけ重視するか(0なら追跡者どうしの散らばりだけを見る)。
 *   隠し情報のため、追跡者の開始駅は逃走者の実際の開始駅に依存させない(spawn.ts)。0のままが安全
 */
export const SPAWN_TOLERANCE = 0.85;
export const SPAWN_FUGITIVE_WEIGHT = 0;

/**
 * ルールの標準値(上の定数・関数をまとめたもの)。マップは Board.rules で、一部だけ上書きできる。
 * ゲームの処理は、定数を直接使わず rulesOf(board) を使うこと。
 */
export const DEFAULT_RULES: RuleSet = {
  maxRounds: MAX_ROUNDS,
  revealRounds: REVEAL_ROUNDS,
  chaserTickets: CHASER_TICKETS,
  fugitiveTickets: FUGITIVE_TICKETS,
  transferTickets: TRANSFER_TICKETS,
  blackTickets: blackTicketsFor,
  doubleCards: doubleCardsFor,
  spawnTolerance: SPAWN_TOLERANCE,
  spawnFugitiveWeight: SPAWN_FUGITIVE_WEIGHT,
};

/** そのマップで使うルールの数値(標準値に、マップの上書きを重ねたもの) */
export function rulesOf(board: Board): RuleSet {
  return { ...DEFAULT_RULES, ...board.rules };
}

export const MIN_SEATS = 2;
export const MAX_SEATS = 8; // 逃走者1 + 追跡者7
