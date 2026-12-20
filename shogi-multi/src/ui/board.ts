import { clear, el } from './dom';
import { SEAT_COLORS, SEAT_NAMES, displayName } from '../game/settings';
import { SIZE, currentSeat, kingThreatened, movesFrom } from '../game/rules';
import type { GameState, Kind, Piece, Pos } from '../game/types';

const GLYPH: Record<Kind, string> = { K: '王', G: '金', S: '銀', P: '歩', R: '飛' };
export const glyph = (p: Piece) => (p.promoted ? 'と' : GLYPH[p.kind]);
const same = (a: Pos | null, b: Pos) => !!a && a[0] === b[0] && a[1] === b[1];

export interface PlayHandlers {
  onCell(r: number, c: number): void;
  onQuit(): void;
  onSkip(): void;
}

/** 盤とプレイヤー表示を描く。selected があれば、その駒の行き先を強調する */
export function renderPlay(root: HTMLElement, s: GameState, selected: Pos | null, h: PlayHandlers): void {
  clear(root);
  const seat = currentSeat(s);
  const human = s.players[s.turn].kind === 'human';
  const targets = selected ? movesFrom(s.board, selected[0], selected[1]) : [];
  const perSeat = Math.ceil(s.moves / s.seats.length);

  const status = s.finished
    ? 'ゲーム終了'
    : human
      ? `${displayName(s.players, s.turn)}(${SEAT_NAMES[seat]})の番です`
      : `${displayName(s.players, s.turn)}(${SEAT_NAMES[seat]})が考え中…`;

  const cells: HTMLElement[] = [];
  for (let r = 0; r < SIZE; r++)
    for (let c = 0; c < SIZE; c++) {
      const p = s.board[r][c];
      const move = targets.find((m) => m.to[0] === r && m.to[1] === c);
      const classes = ['cell'];
      if (same(selected, [r, c])) classes.push('cell--selected');
      if (move) classes.push(p ? 'cell--capture' : 'cell--target');
      if (s.lastMove && (same(s.lastMove.from, [r, c]) || same(s.lastMove.to, [r, c]))) classes.push('cell--last');
      if (p?.kind === 'K' && kingThreatened(s.board, p.owner)) classes.push('cell--danger');
      const color = p ? SEAT_COLORS[p.owner] : null;
      cells.push(
        el(
          'button',
          {
            class: classes.join(' '),
            type: 'button',
            'aria-label': `${r + 1}行${c + 1}列${p ? ` ${SEAT_NAMES[p.owner]}の${glyph(p)}` : ''}`,
            onClick: () => h.onCell(r, c),
          },
          p &&
            el('span', {
              class: `piece piece--${p.kind}${p.promoted ? ' piece--promoted' : ''}`,
              style: `--seat-bg:${color!.hex};--seat-fg:${color!.text};--turn:${p.owner * 90}deg`,
              textContent: glyph(p),
            }),
        ),
      );
    }

  const players = s.players.map((pl, i) => {
    const sc = SEAT_COLORS[s.seats[i]];
    const mine = s.scores[s.seats[i]];
    return el(
      'li',
      { class: `player${i === s.turn && !s.finished ? ' player--current' : ''}`, style: `--seat-bg:${sc.hex};--seat-fg:${sc.text}` },
      el('span', { class: 'player-badge', textContent: displayName(s.players, i).slice(0, 1) }),
      el('span', { class: 'player-name', textContent: `${displayName(s.players, i)}${pl.kind === 'bot' ? '(Bot)' : ''}` }),
      el('span', { class: 'player-seat', textContent: `${SEAT_NAMES[s.seats[i]]}・${sc.label}` }),
      el('span', { class: 'player-score', textContent: `${mine}点` }),
    );
  });

  root.append(
    el(
      'main',
      { class: 'play' },
      el('div', { class: 'status', role: 'status', 'aria-live': 'polite' },
        el('strong', { textContent: status }),
        el('span', { class: 'status-sub', textContent: `${Math.min(perSeat, 50)} / 50 手` })),
      !s.finished && human && kingThreatened(s.board, seat) &&
        el('div', { class: 'warn', textContent: '⚠ あなたの王が狙われています!' }),
      el('div', { class: 'board', role: 'grid' }, ...cells),
      el('ul', { class: 'players' }, ...players),
      el('div', { class: 'actions' },
        !s.finished && !human && el('button', { class: 'btn', type: 'button', onClick: h.onSkip, textContent: 'スキップ' }),
        el('button', { class: 'btn btn--ghost', type: 'button', onClick: h.onQuit, textContent: 'やめる' })),
    ),
  );
}
