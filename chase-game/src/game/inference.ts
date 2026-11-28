/**
 * 公開情報だけから、逃走者について推理できること。追跡者Botが使う。
 * (逃走者の本当の位置・チケットは一切見ない。publicState() を通した状態を渡すこと)
 */
import { FUGITIVE_TICKETS, TRANSFER_TICKETS, blackTicketsFor, doubleCardsFor } from './config';
import { adjacency } from './rules';
import type { Board, GameState, Tickets } from './types';

/**
 * 逃走者がいる可能性のある駅と、その確からしさ(重み。合計は1)。
 *
 * 逃走者の記録(手数ごと)を順にたどる:
 *  ・公開された手数 … その駅だけになる
 *  ・それ以外      … 公開された手段で行ける隣の駅へ広げる。ブラックなら手段を問わず(船も)広げる。
 *                   各駅の重みは、行き先の数で等しく分ける(逃走者がランダムに選ぶとした場合の確率)
 *  ・追跡者がいた/止まった駅は除く(いたら捕まっているので)
 * 追跡者の移動は「逃走者のターン(LogEntry.turn)」ごとにまとめて反映する。
 * 2×カードの2手は同じターンなので、その間は追跡者の位置が変わらない。
 */
export function fugitiveStationWeights(pub: GameState, board: Board): Map<number, number> {
  const adj = adjacency(board);
  const cp = pub.chaserStart.slice();
  let W = new Map<number, number>();
  for (const s of board.fugitiveStarts) W.set(s, 1 / board.fugitiveStarts.length);
  let applied = 0; // 反映済みの追跡者ターン

  const normalize = (m: Map<number, number>): void => {
    let total = 0;
    for (const v of m.values()) total += v;
    if (total > 0) for (const [k, v] of m) m.set(k, v / total); // 手数が進むほど値が小さくなるので毎回そろえる
  };
  const applyTurn = (turn: number): void => {
    for (const m of pub.chaserMoves) {
      if (m.round !== turn) continue;
      cp[m.player - 1] = m.to;
      W.delete(m.to);
    }
    for (const c of cp) W.delete(c);
    normalize(W);
  };
  const catchUp = (upTo: number): void => {
    while (applied < upTo) applyTurn(++applied);
  };

  for (const e of pub.log) {
    catchUp(e.turn - 1);
    if (e.revealedPos !== null) {
      W = new Map([[e.revealedPos, 1]]);
      continue;
    }
    const next = new Map<number, number>();
    for (const [u, w] of W) {
      const dests = new Set<number>();
      for (const n of adj[u]) {
        const usable = e.mode === 'black' || n.mode === e.mode;
        if (usable && !cp.includes(n.to)) dests.add(n.to);
      }
      for (const t of dests) next.set(t, (next.get(t) ?? 0) + w / dests.size);
    }
    normalize(next);
    W = next;
  }
  if (pub.log.length > 0) catchUp(pub.log[pub.log.length - 1].turn);

  if (W.size === 0) {
    // 矛盾した場合の保険: 追跡者のいない全駅を同じ重みで
    const free = board.stations.map((st) => st.id).filter((id) => !cp.includes(id));
    return new Map(free.map((id) => [id, 1 / free.length]));
  }
  return W;
}

/** 逃走者がいる可能性のある駅(重みが0より大きい駅)。小さい順。 */
export function possibleFugitiveStations(pub: GameState, board: Board): number[] {
  return [...fugitiveStationWeights(pub, board).keys()].sort((x, y) => x - y);
}

/**
 * 逃走者のチケット残りを、公開情報だけから計算する。
 * 最初の枚数はルール上の既知の値、使った分は公開ログ(ブラックも「黒」として見える)、
 * 追跡者が使ったチケットは逃走者に渡る(公開)。
 */
export function inferFugitiveTickets(pub: GameState): { tickets: Tickets; doubleCards: number } {
  const chasers = pub.players.length - 1;
  const tickets: Tickets = { ...FUGITIVE_TICKETS, black: blackTicketsFor(chasers) };
  for (const e of pub.log) tickets[e.mode] -= 1;
  if (TRANSFER_TICKETS) for (const m of pub.chaserMoves) if (m.mode !== 'black') tickets[m.mode] += 1;
  const doubleEntries = pub.log.filter((e) => e.double).length; // 2×の手は2手とも印が付く(途中なら1手)
  return { tickets, doubleCards: doubleCardsFor(chasers) - Math.ceil(doubleEntries / 2) };
}
