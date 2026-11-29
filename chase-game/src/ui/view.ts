/**
 * 画面に渡す「見せてよい情報だけ」をまとめた表示用データ(ビューモデル)。
 *
 * 画面(screens/*.ts)はこのデータだけからHTMLを作る。ゲームの完全な状態は渡さないので、
 * ここで落とした秘密(逃走者の位置・チケット・2×の残り・軌跡)は画面に出ようがない。
 *
 *  ・pub は必ず publicState() を通した状態(逃走者本人の画面でも同じ)
 *  ・逃走者の秘密は、逃走者本人が見ている画面でだけ secret に入れる
 *  ・結果画面(ゲーム終了後)だけは、軌跡を含む完全な状態を見せてよい
 *
 * localView() は、1台の端末を交代で使う今の遊び方のために、ui(状態)から作る。
 */
import { canDouble, legalMoves, publicState } from '../game/rules';
import type { Board, GameState, Move, Tickets } from '../game/types';
import { type MapDef, getMap } from '../maps';
import { dispName } from './format';
import type { Ui } from './state';

/** 逃走者本人にだけ見せる秘密 */
export interface FugitiveSecret {
  pos: number;
  tickets: Tickets;
  doubleCards: number;
}

/** 対戦中の画面に渡すデータ */
export interface PlayView {
  board: Board;
  /** 背景の絵・ルール文の言い回し */
  map: MapDef;
  /** publicState() を通した状態 */
  pub: GameState;
  /** 逃走者本人の画面でだけ入る。それ以外は null */
  secret: FugitiveSecret | null;
  /** 見ている人が、いま手を選べるか */
  myTurn: boolean;
  /** 指せる手(myTurn のときだけ。それ以外は空) */
  moves: Move[];
  /** 2×カードを使えるか(逃走者本人の画面でだけ true になりうる) */
  canDouble: boolean;
  /** 2×カードの2手目を待っているか(公開情報) */
  pendingDouble: boolean;
  doubleArmed: boolean;
  selected: number | null;
  inspect: number | null;
  hint: boolean;
  zoom: number;
  showNames: boolean;
  showRules: boolean;
  /** 行動ログ(公開してよい文だけ) */
  feed: string[];
  /** 手番の人の表示名(dispName の形式) */
  turnName: string;
  /** 見ている人以外の番で、だれを待っているか(手番のプレイヤー番号)。自分の番なら null */
  waitingFor: number | null;
  /** Botが考えている最中か */
  thinking: boolean;
  /** 開発用デバッグ表示(この端末だけの設定)。オフなら必ず null */
  localDebugPos: number | null;
}

/** 結果画面に渡すデータ(ゲーム終了後だけ作る) */
export interface ResultView {
  board: Board;
  map: MapDef;
  /** 終了後なので、軌跡を含む完全な状態 */
  final: GameState;
  zoom: number;
  showNames: boolean;
  feed: string[];
}

/** 1台の端末で遊ぶときの、対戦中の画面のデータ */
export function localView(ui: Ui): PlayView {
  const g = ui.game!;
  const pub = publicState(g);
  const cur = g.players[g.turn];
  const myTurn = !cur.isBot && ui.holder === g.turn && !ui.thinking;
  const isSecret = myTurn && cur.role === 'fugitive';
  const f = g.players[0];
  return {
    board: ui.board,
    map: getMap(ui.board.id),
    pub,
    secret: isSecret ? { pos: f.pos, tickets: { ...f.tickets }, doubleCards: f.doubleCards } : null,
    myTurn,
    moves: myTurn ? legalMoves(g, ui.board, g.turn) : [],
    canDouble: isSecret && canDouble(g),
    pendingDouble: g.pendingDouble,
    doubleArmed: ui.doubleArmed,
    selected: ui.selected,
    inspect: ui.inspect,
    hint: ui.hint,
    zoom: ui.zoom,
    showNames: ui.showNames,
    showRules: ui.showRules,
    feed: ui.feed,
    turnName: dispName(pub, pub.turn),
    waitingFor: myTurn ? null : g.turn,
    thinking: ui.thinking,
    localDebugPos: ui.debug ? f.pos : null,
  };
}

/** 1台の端末で遊ぶときの、結果画面のデータ */
export function localResultView(ui: Ui): ResultView {
  const g = ui.game!;
  if (!g.winner) throw new Error('結果画面は、ゲームの終了後にだけ作れます。');
  return { board: ui.board, map: getMap(ui.board.id), final: g, zoom: ui.zoom, showNames: ui.showNames, feed: ui.feed };
}
