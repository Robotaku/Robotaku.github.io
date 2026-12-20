import { chooseMove } from './game/bot';
import type { BotLevel } from './game/bot';
import { applyMove, count, flipsFor, initialState, legalMoves, N, winner } from './game/rules';
import type { GameState, Player } from './game/rules';

type Mode = 'bot' | 'human';
interface Settings {
  mode: Mode;
  /** 人間が持つ色(vs Bot のとき) */
  me: Player;
  level: BotLevel;
  hints: boolean;
}

const KEY = 'reversi-settings';
const DEFAULTS: Settings = { mode: 'bot', me: 1, level: 'normal', hints: true };
const root = document.getElementById('app') as HTMLElement;

function load(): Settings {
  try {
    const s = JSON.parse(window.localStorage.getItem(KEY) ?? '{}');
    return {
      mode: s.mode === 'human' ? 'human' : 'bot',
      me: s.me === 2 ? 2 : 1,
      level: ['easy', 'normal', 'hard'].includes(s.level) ? s.level : DEFAULTS.level,
      hints: s.hints !== false,
    };
  } catch {
    return { ...DEFAULTS };
  }
}
function save(): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* 保存できなくても遊べる */
  }
}

let settings = load();
let game: GameState = initialState();
/** 打つ直前の状態(「待った」用)。vs Bot では人間の手番まで戻す */
let history: GameState[] = [];
let timer: number | undefined;

const NAME: Record<Player, string> = { 1: '黒', 2: '白' };
const LEVELS: Array<[BotLevel, string]> = [['easy', 'よわい'], ['normal', 'ふつう'], ['hard', 'つよい']];

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, cls?: string, text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function choice<T extends string | number | boolean>(
  label: string, options: Array<[T, string]>, value: T, onPick: (v: T) => void,
): HTMLElement {
  const wrap = el('div', 'field');
  wrap.append(el('div', 'label', label));
  const row = el('div', 'choices');
  for (const [v, text] of options) {
    const b = el('button', 'choice' + (v === value ? ' selected' : ''), text);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(v === value));
    b.onclick = () => onPick(v);
    row.append(b);
  }
  wrap.append(row);
  return wrap;
}

function showSetup(): void {
  window.clearTimeout(timer);
  root.replaceChildren();
  const box = el('main', 'screen');
  box.append(el('h1', undefined, 'リバーシ'));
  box.append(el('p', 'lead', '8×8の盤で、相手の石を挟んでひっくり返す定番ゲームです。'));
  const rerender = (): void => { save(); showSetup(); };
  box.append(choice<Mode>('対戦相手', [['bot', 'Bot と対戦'], ['human', '2人で交代']], settings.mode,
    (v) => { settings.mode = v; rerender(); }));
  if (settings.mode === 'bot') {
    box.append(choice<Player>('あなたの色', [[1, '黒(先手)'], [2, '白(後手)']], settings.me,
      (v) => { settings.me = v; rerender(); }));
    box.append(choice<BotLevel>('Botの強さ', LEVELS, settings.level,
      (v) => { settings.level = v; rerender(); }));
  }
  box.append(choice<boolean>('打てる場所の表示', [[true, 'あり'], [false, 'なし']], settings.hints,
    (v) => { settings.hints = v; rerender(); }));
  const start = el('button', 'primary', 'ゲーム開始');
  start.type = 'button';
  start.onclick = startGame;
  box.append(start);
  const back = el('a', 'back', 'ハブページへ戻る');
  back.setAttribute('href', '../../');
  box.append(back);
  root.append(box);
}

const isBot = (p: Player): boolean => settings.mode === 'bot' && p !== settings.me;

function startGame(): void {
  game = initialState();
  history = [];
  render();
}

function play(idx: number): void {
  if (game.finished || isBot(game.current)) return;
  if (flipsFor(game.board, idx, game.current).length === 0) return;
  history.push(game);
  game = applyMove(game, idx);
  render();
}

function undo(): void {
  if (history.length === 0) return;
  window.clearTimeout(timer);
  // vs Bot: 人間の手番になるまで戻す
  do {
    game = history.pop() as GameState;
  } while (history.length > 0 && isBot(game.current));
  render();
}

function render(): void {
  window.clearTimeout(timer);
  root.replaceChildren();
  const main = el('main', 'screen play');
  const { black, white } = count(game.board);
  const score = el('div', 'score');
  for (const p of [1, 2] as Player[]) {
    const label = settings.mode === 'bot' ? (isBot(p) ? 'Bot' : 'あなた') : NAME[p];
    const side = el('div', 'side' + (!game.finished && game.current === p ? ' active' : ''));
    side.append(el('span', `disc d${p}`), el('span', 'who', `${label}(${NAME[p]})`),
      el('strong', 'n', String(p === 1 ? black : white)));
    score.append(side);
  }
  main.append(score);

  const status = el('p', 'status');
  status.setAttribute('role', 'status');
  if (game.finished) {
    const w = winner(game.board);
    status.textContent = w === 0 ? '引き分け!'
      : settings.mode === 'bot' ? (isBot(w) ? 'Botの勝ち' : 'あなたの勝ち!') : `${NAME[w]}の勝ち!`;
    status.classList.add('result');
  } else {
    const pass = game.passed ? `${NAME[game.passed]}は打てる場所がないのでパス。 ` : '';
    status.textContent = pass + (isBot(game.current) ? 'Botが考え中…' : `${NAME[game.current]}の番です`);
  }
  main.append(status);

  const hints = new Set(
    settings.hints && !game.finished && !isBot(game.current) ? legalMoves(game.board, game.current) : [],
  );
  const board = el('div', 'board');
  board.style.setProperty('--n', String(N));
  game.board.forEach((cell, i) => {
    const b = el('button', 'cell' + (i === game.last ? ' last' : '') + (hints.has(i) ? ' hint' : ''));
    b.type = 'button';
    const coord = `${'abcdefgh'[i % N]}${Math.floor(i / N) + 1}`;
    b.setAttribute('aria-label', `${coord} ${cell === 0 ? '空' : NAME[cell]}`);
    if (cell !== 0) b.append(el('span', `disc d${cell}`));
    b.onclick = () => play(i);
    board.append(b);
  });
  main.append(board);

  const bar = el('div', 'bar');
  const u = el('button', 'sub', '1手戻す');
  u.type = 'button';
  u.disabled = history.length === 0;
  u.onclick = undo;
  const again = el('button', 'sub', game.finished ? 'もう一度' : '最初から');
  again.type = 'button';
  again.onclick = () => (game.finished || window.confirm('最初からやり直しますか?') ? startGame() : undefined);
  const quit = el('button', 'sub', '設定へ');
  quit.type = 'button';
  quit.onclick = () => (game.finished || window.confirm('ゲームをやめて設定に戻りますか?') ? showSetup() : undefined);
  bar.append(u, again, quit);
  main.append(bar);
  root.append(main);

  if (!game.finished && isBot(game.current)) {
    timer = window.setTimeout(() => {
      history.push(game);
      game = applyMove(game, chooseMove(game, settings.level));
      render();
    }, 500);
  }
}

showSetup();
