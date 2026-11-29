/** 画面で共通して使う、文字列まわりの小さな部品。 */
import { MODE_LABEL, MODES } from '../game/types';
import type { Board, GameState, Role, TicketKind, Tickets } from '../game/types';
import { CHASER_COLORS } from './boardView';

/** ログ欄に出す手段の1文字表記(呼び名の頭文字。ブラックは「黒」) */
export const shortLabel = (board: Board, kind: TicketKind): string => (kind === 'black' ? '黒' : modeLabel(board, kind)[0]);

/** ユーザー入力(名前)をHTMLに埋め込む前のエスケープ */
export const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** 「名前(Bot)」の形式。Botのときだけ(Bot)を付ける */
export const dispName = (g: GameState, i: number): string => `${esc(g.players[i].name)}${g.players[i].isBot ? '(Bot)' : ''}`;
export const roleLabel = (r: Role): string => (r === 'fugitive' ? '逃走者' : '追跡者');
export const chaserColor = (i: number): string => CHASER_COLORS[(i - 1) % CHASER_COLORS.length];

/** 手段の呼び名(マップによって変わる。例: 地下鉄→鉄道) */
export const modeLabel = (board: Board, kind: TicketKind): string => board.modeLabels?.[kind] ?? MODE_LABEL[kind];

/** 地点の表示名。実在の地名があれば地名、なければ「駅12」のような番号 */
export const stationLabel = (board: Board, id: number): string => board.stations.find((s) => s.id === id)?.name ?? `駅${id}`;

/** 地名と読み(かな)。読みがなければ地名だけ。例: 蹴上(けあげ) */
export const stationWithKana = (board: Board, id: number): string => {
  const s = board.stations.find((x) => x.id === id);
  return s?.name && s.kana ? `${s.name}(${s.kana})` : stationLabel(board, id);
};

/** この盤面の地点が、実在の地名を持っているか */
export const hasNames = (board: Board): boolean => board.stations.some((s) => s.name);

/** チケット残りのチップ。ブラックは逃走者本人の画面(withBlack=true)でだけ出す */
export function chipsHtml(board: Board, t: Tickets, withBlack = false): string {
  const base = MODES.map((m) => `<span class="chip ${m}">${modeLabel(board, m)} ${t[m]}</span>`).join('');
  return withBlack ? `${base}<span class="chip black">${modeLabel(board, 'black')} ${t.black}</span>` : base;
}
