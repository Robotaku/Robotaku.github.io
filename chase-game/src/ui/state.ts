/**
 * 画面の状態(アプリ全体で1つだけ持つ)。
 * ・どの画面を出しているか、設定中の席、進行中のゲーム、などをここに集める。
 * ・各画面ファイル(screens/*.ts)はこの状態を読んでHTMLを作るだけ。変更は app.ts が行う。
 */
import type { Board, GameState, SeatConfig } from '../game/types';
import { MAPS, getMap } from '../maps';
import type { MapDef } from '../maps';

export type Screen = 'setup' | 'handoff' | 'play' | 'result';

export interface Ui {
  screen: Screen;
  seats: SeatConfig[];
  debug: boolean;
  hint: boolean;
  game: GameState | null;
  holder: number | null; // 端末を今持っている人間のプレイヤー番号
  selected: number | null;
  feed: string[];
  zoom: number;
  showRules: boolean;
  thinking: boolean;
  centerOn: number | null;
  doubleArmed: boolean; // 逃走者が「2×カードを使う」を選んだ状態(次の1手目に宣言が付く)
  mapId: string; // 設定画面で選んでいるマップ
  board: Board; // いま遊んでいる(または次に遊ぶ)マップの盤面。ゲーム開始時に mapId から決める
  showNames: boolean; // 地名を盤面に全部表示するか(地名のあるマップだけ意味がある)
  inspect: number | null; // タップして地名と読みを見ている地点(公開されている情報だけ。ゲームの操作とは別)
}

/** Botが1手指すまでの待ち時間(ミリ秒)。何をしたか見えるように少し間を置く。 */
export const BOT_DELAY = 800;

export const ui: Ui = {
  screen: 'setup',
  seats: [
    { name: 'プレイヤー1', isBot: false, role: 'fugitive', difficulty: 'normal' },
    { name: 'プレイヤー2', isBot: false, role: 'chaser', difficulty: 'normal' },
    { name: 'Bot1', isBot: true, role: 'chaser', difficulty: 'normal' },
  ],
  debug: false,
  hint: false,
  game: null,
  holder: null,
  selected: null,
  feed: [],
  zoom: typeof window !== 'undefined' && window.innerWidth < 700 ? 2 : 1,
  showRules: false,
  thinking: false,
  centerOn: null,
  doubleArmed: false,
  mapId: MAPS[0].board.id,
  board: MAPS[0].board,
  showNames: typeof window !== 'undefined' && window.innerWidth >= 700, // 広い画面は既定でオン、スマホは既定でオフ
  inspect: null,
};

/** いま遊んでいるマップの定義(背景・ルール文の言い回し) */
export function currentMap(): MapDef {
  return getMap(ui.board.id);
}
