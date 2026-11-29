/**
 * 端末へ送るデータ(ServerView)を作る、ただ1つの場所。ほかのファイルで送るデータを組み立てないこと。
 *
 *  chaserView   … 逃走者本人以外(追跡者・未参加の人・管理者)。publicState() の結果と公開情報だけを受け取る
 *  fugitiveView … 逃走者本人。chaserView に、秘密(secret)・指せる手・2×の可否を足す
 *  buildView    … 上の2つの振り分け。勝敗が決まったら、全員に完全な状態(final)を付ける
 *  lobbyView    … 対戦前
 *
 * chaserView は完全な状態を受け取れない(引数が公開状態だけ)ので、秘密を入れようがない。
 * 念のため、公開状態でないものを渡されたら例外にする。
 */
import { canDouble, legalMoves, publicState } from '../../src/game/rules';
import type { GameState } from '../../src/game/types';
import { getMap } from '../../src/maps';
import { dispName } from '../../src/ui/format';
import { type PublicMeta, type ServerView, type Viewer, PROTOCOL_VERSION } from './protocol';

function assertPublic(pub: GameState): void {
  const f = pub.players[0];
  if (f.pos !== -1 || f.doubleCards !== -1 || f.tickets.black !== -1 || pub.fugitiveTrail.length !== 0) {
    throw new Error('chaserView には publicState() を通した状態を渡してください。');
  }
}

function base(meta: PublicMeta, viewer: Viewer): Omit<ServerView, 'game'> {
  return { v: PROTOCOL_VERSION, phase: meta.phase, mapId: meta.mapId, seq: meta.seq, seats: meta.seats, you: viewer, feed: meta.feed };
}

/** 対戦前の画面のデータ */
export function lobbyView(meta: PublicMeta, viewer: Viewer): ServerView {
  return { ...base(meta, viewer), game: null };
}

/** 逃走者本人以外が見るデータ。pub は必ず publicState() の結果 */
export function chaserView(pub: GameState, meta: PublicMeta, viewer: Viewer): ServerView {
  assertPublic(pub);
  const board = getMap(meta.mapId).board;
  const cur = pub.players[pub.turn];
  // 追跡者の指せる手は、他の追跡者の位置とチケットだけで決まる(逃走者の位置には依存しない)
  const myTurn = !pub.winner && viewer.player !== null && viewer.player === pub.turn && !cur.isBot && cur.role === 'chaser';
  return {
    ...base(meta, viewer),
    game: {
      pub,
      myTurn,
      moves: myTurn ? legalMoves(pub, board, pub.turn) : [],
      canDouble: false,
      pendingDouble: pub.pendingDouble,
      turnName: dispName(pub, pub.turn),
      waitingFor: myTurn ? null : pub.turn,
      thinking: !pub.winner && cur.isBot,
    },
  };
}

/** 逃走者本人が見るデータ。対戦中はいつでも自分の秘密が見える(自分の端末なので) */
export function fugitiveView(state: GameState, meta: PublicMeta, viewer: Viewer): ServerView {
  const v = chaserView(publicState(state), meta, viewer);
  const g = v.game!;
  const f = state.players[0];
  const myTurn = !state.winner && viewer.player === 0 && state.turn === 0 && !f.isBot;
  g.myTurn = myTurn;
  g.moves = myTurn ? legalMoves(state, getMap(meta.mapId).board, 0) : [];
  g.canDouble = myTurn && canDouble(state);
  g.waitingFor = myTurn ? null : state.turn;
  g.secret = { pos: f.pos, tickets: { ...f.tickets }, doubleCards: f.doubleCards };
  return v;
}

/**
 * 見ている人に合わせたデータ。state が null ならロビー。
 * 勝敗が決まったら、だれにでも軌跡を含む完全な状態(final)を付ける(もう隠す必要がない)。
 */
export function buildView(state: GameState | null, meta: PublicMeta, viewer: Viewer): ServerView {
  if (!state) return lobbyView(meta, viewer);
  if (state.winner) {
    const v = chaserView(publicState(state), meta, viewer);
    v.game!.final = structuredClone(state);
    return v;
  }
  return viewer.player === 0 ? fugitiveView(state, meta, viewer) : chaserView(publicState(state), meta, viewer);
}
