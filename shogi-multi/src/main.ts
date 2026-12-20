import { chooseMove } from './game/bot';
import { applyMove, createGame, currentSeat, isLegal } from './game/rules';
import { loadSettings, sanitizeSettings, saveSettings } from './game/settings';
import type { BotSpeed, GameState, Pos, Settings } from './game/types';
import { renderPlay } from './ui/board';
import { renderResult } from './ui/result';
import { renderSetup } from './ui/setup';

const root = document.getElementById('app') as HTMLElement;
const storage = (() => {
  try { return window.localStorage; } catch { return null; }
})();

const BOT_DELAY: Record<BotSpeed, number> = { normal: 700, fast: 250, instant: 0 };
const RESULT_DELAY = 1000;

let settings: Settings = loadSettings(storage);
let game: GameState | null = null;
let selected: Pos | null = null;
let timer: number | undefined;
let skipping = false;

const cancelTimer = () => { if (timer !== undefined) { window.clearTimeout(timer); timer = undefined; } };
const isBotTurn = () => !!game && !game.finished && game.players[game.turn].kind === 'bot';

function showSetup(): void {
  cancelTimer();
  game = null;
  renderSetup(root, settings, {
    onChange: (s) => { settings = s; saveSettings(storage, settings); },
    onStart: (s) => { settings = sanitizeSettings(s); saveSettings(storage, settings); startGame(); },
  });
}

function startGame(): void {
  cancelTimer();
  skipping = false;
  selected = null;
  game = createGame(settings);
  show();
}

function show(): void {
  if (!game) return;
  const state = game;
  renderPlay(root, state, selected, handlers);
  if (state.finished) {
    cancelTimer();
    timer = window.setTimeout(() => { if (game) renderResult(root, game, { onAgain: startGame, onSetup: showSetup }); }, RESULT_DELAY);
    return;
  }
  scheduleBot();
}

function scheduleBot(): void {
  cancelTimer();
  if (!isBotTurn()) { skipping = false; return; }
  const delay = skipping ? 0 : BOT_DELAY[settings.botSpeed];
  if (delay === 0) {
    let s = game!;
    while (!s.finished && s.players[s.turn].kind === 'bot') s = applyMove(s, chooseMove(s, settings.botLevel));
    game = s;
    show();
    return;
  }
  timer = window.setTimeout(() => {
    if (!game || !isBotTurn()) return;
    game = applyMove(game, chooseMove(game, settings.botLevel));
    show();
  }, delay);
}

const handlers = {
  onCell(r: number, c: number): void {
    if (!game || game.finished || isBotTurn()) return;
    const p = game.board[r][c];
    if (selected && isLegal(game, { from: selected, to: [r, c] })) {
      game = applyMove(game, { from: selected, to: [r, c] });
      selected = null;
    } else if (p && p.owner === currentSeat(game) && !(selected && selected[0] === r && selected[1] === c)) {
      selected = [r, c];
    } else {
      selected = null;
    }
    show();
  },
  onQuit(): void {
    if (window.confirm('ゲームをやめて設定に戻りますか?')) showSetup();
  },
  onSkip(): void {
    if (!isBotTurn()) return;
    skipping = true;
    cancelTimer();
    scheduleBot();
  },
};

showSetup();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
