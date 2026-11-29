/**
 * オンライン対戦: サーバーから届いたデータ(ServerView)を、画面のデータ(PlayView / ResultView)に変換する。
 * DOMに触れない純粋な関数。画面だけの状態(選んでいる駅・拡大率など)は端末側の ClientUi から足す。
 *
 * 隠し情報: ここで使うのはサーバーが「この人に見せてよい」と判断して送ってきたデータだけ。
 * secret は逃走者本人の端末にだけ届き、final は勝敗が決まってからだけ届く。
 * デバッグ表示(localDebugPos)はオンラインでは常に null。
 */
import type { FugitiveSecret as WireSecret, GameView, ServerView } from '../../../server/core/protocol';
import { getMap } from '../../maps';
import type { FugitiveSecret, PlayView, ResultView } from '../view';

/** 端末側だけで持つ、画面の状態(サーバーには送らない) */
export interface ClientUi {
  doubleArmed: boolean;
  selected: number | null;
  inspect: number | null;
  hint: boolean;
  zoom: number;
  showNames: boolean;
  showRules: boolean;
}

/** 通信の形と画面の形が同じであること(ずれたら型エラーになる) */
const sameSecret = (s: WireSecret): FugitiveSecret => s;

/** 対戦中の画面のデータ。game が null(ロビー)なら例外 */
export function toPlayView(v: ServerView, c: ClientUi): PlayView {
  const g: GameView | null = v.game;
  if (!g) throw new Error('対戦中のデータではありません。');
  const map = getMap(v.mapId);
  return {
    board: map.board,
    map,
    pub: g.pub,
    secret: g.secret ? sameSecret(g.secret) : null,
    myTurn: g.myTurn,
    moves: g.moves,
    canDouble: g.canDouble,
    pendingDouble: g.pendingDouble,
    doubleArmed: c.doubleArmed,
    selected: c.selected,
    inspect: c.inspect,
    hint: c.hint,
    zoom: c.zoom,
    showNames: c.showNames,
    showRules: c.showRules,
    feed: v.feed,
    turnName: g.turnName,
    waitingFor: g.waitingFor,
    thinking: g.thinking,
    localDebugPos: null,
  };
}

/** 結果画面のデータ。勝敗が決まったあと(final があるとき)だけ作れる。なければ null */
export function toResultView(v: ServerView, c: Pick<ClientUi, 'zoom' | 'showNames'>): ResultView | null {
  const final = v.game?.final;
  if (!final || !final.winner) return null;
  const map = getMap(v.mapId);
  return { board: map.board, map, final, zoom: c.zoom, showNames: c.showNames, feed: v.feed };
}
