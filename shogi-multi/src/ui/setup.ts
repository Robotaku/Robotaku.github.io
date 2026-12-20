import { clear, el } from './dom';
import { SEAT_COLORS, autoName } from '../game/settings';
import type { BotLevel, BotSpeed, Settings } from '../game/types';

export const RULES = [
  '盤は9×9。各自の駒は10枚(王・金2・銀2・歩4・飛1。飛は前列中央)。',
  '自分の番に駒を1つ動かします。相手の駒があるマスに入ると取れます(持ち駒はありません)。',
  '王を取った人が、その場で勝ちです。',
  '王の取り合いにならず各自50手に達したら、取った駒の点数(飛5・金銀3・歩1)で勝負。同点首位は引き分け。',
  '動かせる駒がない人は自動でパス。歩が盤の端まで進むと「と」(金と同じ動き)になります。',
  '3人戦は「下」席だけ飛がありません(Bot対局で釣り合いを調整)。席は既定でシャッフルされます。',
];

export interface SetupHandlers {
  onChange(s: Settings): void;
  onStart(s: Settings): void;
}

export function renderSetup(root: HTMLElement, initial: Settings, h: SetupHandlers): void {
  const s: Settings = JSON.parse(JSON.stringify(initial));
  const draw = () => {
    clear(root);
    const change = () => { h.onChange(s); draw(); };
    const rows = s.players.slice(0, s.count).map((p, i) => {
      const color = SEAT_COLORS[i === 3 || (s.count === 3 && i === 2) ? 3 : i];
      return el('li', { class: 'seat-row', style: `--seat-bg:${color.hex};--seat-fg:${color.text}` },
        el('span', { class: 'player-badge', textContent: String(i + 1) }),
        el('input', {
          class: 'input', type: 'text', maxLength: 12, value: p.name, placeholder: autoName(s.players, i),
          'aria-label': `${i + 1}人目の名前`,
          onInput: (e: Event) => { p.name = (e.target as HTMLInputElement).value; h.onChange(s); },
        }),
        el('select', {
          class: 'select', 'aria-label': `${i + 1}人目の種類`,
          onChange: (e: Event) => {
            p.kind = (e.target as HTMLSelectElement).value as 'human' | 'bot';
            if (!s.players.slice(0, s.count).some((x) => x.kind === 'human')) p.kind = 'human'; // 人間は1人以上
            change();
          },
        },
          el('option', { value: 'human', selected: p.kind === 'human', textContent: '人間' }),
          el('option', { value: 'bot', selected: p.kind === 'bot', textContent: 'Bot' })));
    });
    const choice = <T extends string>(label: string, value: T, opts: [T, string][], set: (v: T) => void) =>
      el('label', { class: 'field' }, el('span', { textContent: label }),
        el('select', { class: 'select', onChange: (e: Event) => { set((e.target as HTMLSelectElement).value as T); change(); } },
          ...opts.map(([v, t]) => el('option', { value: v, selected: v === value, textContent: t }))));

    root.append(el('main', { class: 'setup' },
      el('h1', { textContent: 'みつよつ将棋' }),
      el('p', { class: 'lead', textContent: '3人・4人で遊べる、かんたんルールの将棋風ゲーム。1台を交代で使います。' }),
      el('div', { class: 'segmented', role: 'group', 'aria-label': '人数' },
        ...([3, 4] as const).map((n) =>
          el('button', { type: 'button', class: `seg${s.count === n ? ' seg--on' : ''}`, 'aria-pressed': s.count === n,
            onClick: () => { s.count = n; if (!s.players.slice(0, n).some((x) => x.kind === 'human')) s.players[0].kind = 'human'; change(); },
            textContent: `${n}人` }))),
      el('ul', { class: 'seat-rows' }, ...rows),
      el('label', { class: 'field field--check' },
        el('input', { type: 'checkbox', checked: s.shuffle, onChange: (e: Event) => { s.shuffle = (e.target as HTMLInputElement).checked; change(); } }),
        el('span', { textContent: '席をシャッフルする(おすすめ)' })),
      choice<BotLevel>('Botの強さ', s.botLevel, [['easy', 'よわい'], ['normal', 'ふつう']], (v) => (s.botLevel = v)),
      choice<BotSpeed>('Botの速さ', s.botSpeed, [['normal', 'ふつう'], ['fast', 'はやい'], ['instant', '即時']], (v) => (s.botSpeed = v)),
      el('button', { class: 'btn btn--primary', type: 'button', onClick: () => h.onStart(s), textContent: 'はじめる' }),
      el('details', { class: 'rules' }, el('summary', { textContent: 'ルール' }), el('ul', {}, ...RULES.map((t) => el('li', { textContent: t })))),
    ));
  };
  draw();
}
