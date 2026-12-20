export type Kind = 'K' | 'G' | 'S' | 'P' | 'R'; // 王・金・銀・歩・飛
export type Seat = 0 | 1 | 2 | 3; // 0=下(S) 1=左(W) 2=上(N) 3=右(E)
export type Pos = readonly [number, number]; // [行, 列] 0..8、行0が画面の上

export interface Piece {
  kind: Kind;
  owner: Seat;
  /** 歩が成って金になった駒(表示は「と」、得点は3) */
  promoted?: boolean;
}
export type Board = (Piece | null)[][];

export interface Move {
  from: Pos;
  to: Pos;
}

export type BotLevel = 'easy' | 'normal';
export type BotSpeed = 'normal' | 'fast' | 'instant';
export interface PlayerConfig {
  name: string;
  kind: 'human' | 'bot';
}
export interface Settings {
  count: 3 | 4;
  /** 長さ4。先頭から count 人分を使う */
  players: PlayerConfig[];
  shuffle: boolean;
  botLevel: BotLevel;
  botSpeed: BotSpeed;
}

export type EndReason = 'king' | 'limit' | 'stall';
export interface GameState {
  board: Board;
  /** 手番順に並んだ着席中の席。4人=[0,1,2,3]、3人=[0,1,3] */
  seats: Seat[];
  /** seats と同じ順の名前と種類 */
  players: PlayerConfig[];
  /** seats 上の手番インデックス */
  turn: number;
  /** 席ごとの取った駒の点数(長さ4) */
  scores: number[];
  /** 実際に指された手の総数 */
  moves: number;
  lastMove: Move | null;
  finished: boolean;
  reason: EndReason | null;
  /** 勝者の席。引き分けなら複数、なければ空 */
  winners: Seat[];
}
