/**
 * 行動ログに出す、1手の説明文(画面に依存しない純粋な関数)。
 * 逃走者の手は、位置が公開される手数以外では行き先を書かない(隠し情報を守る)。
 */
import { dispName, modeLabel, stationLabel } from '../ui/format';
import type { Board, GameState, TicketKind } from './types';

/** g は移動前の状態を渡す(players[who].pos が出発駅になる) */
export function describeMove(board: Board, g: GameState, who: number, mode: TicketKind, to: number, revealed: boolean): string {
  const p = g.players[who];
  if (p.role === 'fugitive') {
    const how = mode === 'black' ? `${modeLabel(board, 'black')}チケット(手段は秘密)` : modeLabel(board, mode);
    return `逃走者 ${dispName(g, who)}: ${how}で移動${revealed ? `(位置公開! ${stationLabel(board, to)})` : ''}`;
  }
  return `追跡者${who} ${dispName(g, who)}: ${modeLabel(board, mode)}で ${stationLabel(board, p.pos)}→${stationLabel(board, to)}`;
}
