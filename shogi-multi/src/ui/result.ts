import { clear, el } from './dom';
import { SEAT_COLORS, SEAT_NAMES, displayName } from '../game/settings';
import type { GameState } from '../game/types';

const REASON = { king: '王が取られました', limit: '手数の上限に達しました', stall: '全員が動けなくなりました' } as const;

export function renderResult(root: HTMLElement, s: GameState, h: { onAgain(): void; onSetup(): void }): void {
  clear(root);
  const order = s.players.map((_, i) => i).sort((a, b) => s.scores[s.seats[b]] - s.scores[s.seats[a]]);
  const title = s.winners.length === 1
    ? `${displayName(s.players, s.seats.indexOf(s.winners[0]))} の勝ち!`
    : '引き分け';
  root.append(el('main', { class: 'result' },
    el('h1', { textContent: title }),
    el('p', { class: 'lead', textContent: s.reason ? REASON[s.reason] : '' }),
    el('ol', { class: 'ranking' }, ...order.map((i) => {
      const seat = s.seats[i];
      const c = SEAT_COLORS[seat];
      return el('li', { class: `player${s.winners.includes(seat) ? ' player--current' : ''}`, style: `--seat-bg:${c.hex};--seat-fg:${c.text}` },
        el('span', { class: 'player-badge', textContent: displayName(s.players, i).slice(0, 1) }),
        el('span', { class: 'player-name', textContent: displayName(s.players, i) }),
        el('span', { class: 'player-seat', textContent: SEAT_NAMES[seat] }),
        el('span', { class: 'player-score', textContent: `${s.scores[seat]}点` }));
    })),
    el('button', { class: 'btn btn--primary', type: 'button', onClick: h.onAgain, textContent: 'もう一度遊ぶ' }),
    el('button', { class: 'btn', type: 'button', onClick: h.onSetup, textContent: '設定に戻る' }),
  ));
}
