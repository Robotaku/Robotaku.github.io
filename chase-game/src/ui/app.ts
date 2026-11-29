/**
 * アプリの進行制御(コントローラ)。
 *
 *   startGame → proceed → (Botなら) botStep / (人間なら) 中継画面 → 盤面 → 手を選ぶ → commit → proceed …
 *
 * ・ゲームのルールは game/rules.ts、Botの思考は game/bot.ts にあり、ここでは呼ぶだけ。
 * ・画面のHTMLは screens/*.ts が作る。ここでは「今どの画面を出すか」を決めて描画する。
 * ・隠し情報を守る要は proceed(): 人間の手番が替わるたびに必ず中継画面を挟む。
 */
import { chooseMove } from '../game/bot';
import { MAX_SEATS, MIN_SEATS } from '../game/config';
import { applyMove, createGame, legalMoves, validateSeats } from '../game/rules';
import type { Board, Difficulty, GameState, Move, Role, SeatConfig, TicketKind } from '../game/types';
import { getMap } from '../maps';
import { dispName, hasNames, modeLabel, stationLabel } from './format';
import { handoffHtml } from './screens/handoffScreen';
import { playHtml } from './screens/playScreen';
import { resultHtml } from './screens/resultScreen';
import { setupHtml } from './screens/setupScreen';
import { nextScroll } from './scroll';
import { BOT_DELAY, ui } from './state';

let root: HTMLElement;
let timer: number | undefined;

export function startApp(el: HTMLElement): void {
  root = el;
  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  root.addEventListener('input', onInput);
  render();
}

// ---------------------------------------------------------------- 進行制御

function startGame(): void {
  if (validateSeats(ui.seats).length) return;
  window.clearTimeout(timer);
  ui.board = getMap(ui.mapId).board; // 遊ぶマップは、ゲーム開始時に決まる
  ui.game = createGame(ui.board, ui.seats, Math.random);
  ui.holder = null;
  ui.selected = null;
  ui.doubleArmed = false;
  ui.thinking = false;
  ui.feed = ['ゲーム開始! 逃走者から動きます。'];
  proceed();
}

/** 次に何を見せるかを決める。人間が替わるなら必ず中継画面を挟む。 */
function proceed(): void {
  const g = ui.game!;
  ui.selected = null;
  ui.inspect = null;
  if (g.winner) {
    ui.screen = 'result';
    ui.thinking = false;
    render();
    return;
  }
  const p = g.players[g.turn];
  if (p.isBot) {
    ui.screen = 'play';
    ui.thinking = true;
    render();
    timer = window.setTimeout(botStep, BOT_DELAY);
    return;
  }
  ui.thinking = false;
  if (ui.holder !== g.turn) {
    ui.screen = 'handoff';
  } else {
    ui.screen = 'play';
    ui.centerOn = p.pos;
  }
  render();
}

export function describeMove(board: Board, g: GameState, who: number, mode: TicketKind, to: number, revealed: boolean): string {
  const p = g.players[who];
  if (p.role === 'fugitive') {
    const how = mode === 'black' ? `${modeLabel(board, 'black')}チケット(手段は秘密)` : modeLabel(board, mode);
    return `逃走者 ${dispName(g, who)}: ${how}で移動${revealed ? `(位置公開! ${stationLabel(board, to)})` : ''}`;
  }
  return `追跡者${who} ${dispName(g, who)}: ${modeLabel(board, mode)}で ${stationLabel(board, p.pos)}→${stationLabel(board, to)}`;
}

function commit(mv: Move): void {
  const g = ui.game!;
  const who = g.turn;
  const ng = applyMove(g, ui.board, mv);
  const revealed = ng.log.length > g.log.length && ng.log[ng.log.length - 1].revealedPos !== null;
  const text = describeMove(ui.board, g, who, mv.mode, mv.to, revealed); // g は移動前なので players[who].pos が出発駅
  if (mv.double) ui.feed.push(`R${g.round} 逃走者 ${dispName(g, who)}: 2×カードを使用! 続けて2回動きます`);
  ui.feed.push(`R${g.round} ${text}`);
  for (const ps of ng.passed.slice(g.passed.length)) ui.feed.push(`R${ps.round} 追跡者${ps.player} ${dispName(ng, ps.player)}: 動けないのでパス`);
  if (ng.winner) ui.feed.push(`終了: ${ng.winReason}`);
  if (ui.debug) console.debug('[debug] 逃走者の位置:', ng.players[0].pos);
  ui.game = ng;
}

function botStep(): void {
  const g = ui.game!;
  if (g.winner || !g.players[g.turn].isBot) return proceed();
  const mv = chooseMove(g, ui.board, Math.random);
  commit(mv);
  if (ui.game!.winner) {
    render();
    timer = window.setTimeout(proceed, 1000);
  } else proceed();
}

// ---------------------------------------------------------------- イベント

function onClick(e: Event): void {
  const t = e.target as HTMLElement;
  const stEl = t.closest('[data-station]') as HTMLElement | null;
  if (stEl && ui.screen === 'play') return onStationTap(Number(stEl.dataset.station));
  const btn = t.closest('[data-act]') as HTMLElement | null;
  if (!btn) return;
  const act = btn.dataset.act!;
  const i = Number(btn.dataset.i);
  switch (act) {
    case 'add-human':
    case 'add-bot': {
      if (ui.seats.length >= MAX_SEATS) return;
      const bot = act === 'add-bot';
      const n = ui.seats.filter((s) => s.isBot === bot).length + 1;
      ui.seats.push({ name: bot ? `Bot${n}` : `プレイヤー${n}`, isBot: bot, role: 'chaser', difficulty: 'normal' });
      break;
    }
    case 'del-seat':
      if (ui.seats.length > MIN_SEATS) ui.seats.splice(i, 1);
      break;
    case 'preset':
      applyPreset(btn.dataset.p!);
      break;
    case 'start':
      return startGame();
    case 'handoff-ok': {
      ui.holder = ui.game!.turn;
      proceed();
      return;
    }
    case 'mode':
      if (ui.selected !== null) {
        const mv: Move = { to: ui.selected, mode: btn.dataset.mode as TicketKind };
        if (ui.doubleArmed) mv.double = true; // 2×カードの宣言は、続けて動く1手目に付く
        ui.doubleArmed = false;
        ui.selected = null;
        commit(mv);
        proceed();
      }
      return;
    case 'cancel':
      ui.selected = null;
      break;
    case 'double':
      ui.doubleArmed = !ui.doubleArmed;
      break;
    case 'rules':
      ui.showRules = !ui.showRules;
      break;
    case 'hint':
      ui.hint = !ui.hint;
      break;
    case 'names':
      ui.showNames = !ui.showNames;
      break;
    case 'zoom-in':
      ui.zoom = Math.min(3, ui.zoom + 0.5);
      break;
    case 'zoom-out':
      ui.zoom = Math.max(1, ui.zoom - 0.5);
      break;
    case 'again':
      startGame();
      return;
    case 'to-setup':
      window.clearTimeout(timer);
      ui.game = null;
      ui.screen = 'setup';
      break;
  }
  render();
}

function applyPreset(p: string): void {
  const h = (n: number): SeatConfig => ({ name: `プレイヤー${n}`, isBot: false, role: 'chaser', difficulty: 'normal' });
  const b = (n: number): SeatConfig => ({ name: `Bot${n}`, isBot: true, role: 'chaser', difficulty: 'normal' });
  const f = (s: SeatConfig): SeatConfig => ({ ...s, role: 'fugitive' });
  if (p === 'h2') ui.seats = [f(h(1)), h(2)];
  if (p === 'h2b1') ui.seats = [f(h(1)), h(2), b(1)];
  if (p === 'h1b3') ui.seats = [f(h(1)), b(1), b(2), b(3)];
  if (p === 'h2b2') ui.seats = [h(1), f(h(2)), b(1), b(2)];
}

function onChange(e: Event): void {
  const t = e.target as HTMLInputElement | HTMLSelectElement;
  const field = t.dataset.field;
  if (!field) return;
  if (field === 'debug') ui.debug = (t as HTMLInputElement).checked;
  else if (field === 'map') ui.mapId = t.value;
  else {
    const i = Number(t.dataset.i);
    const s = ui.seats[i];
    if (field === 'kind') {
      s.isBot = t.value === 'bot';
      if (/^(Bot|プレイヤー)\d+$/.test(s.name)) {
        const n = ui.seats.filter((x, j) => j !== i && x.isBot === s.isBot).length + 1;
        s.name = s.isBot ? `Bot${n}` : `プレイヤー${n}`;
      }
    } else if (field === 'role') {
      s.role = t.value as Role;
      if (s.role === 'fugitive') {
        ui.seats.forEach((o, j) => j !== i && o.role === 'fugitive' && (o.role = 'chaser'));
        if (s.difficulty === 'hard') s.difficulty = 'normal'; // 逃走者Botに「つよい」はない
      }
    } else if (field === 'difficulty') s.difficulty = t.value as Difficulty;
  }
  render();
}

function onInput(e: Event): void {
  const t = e.target as HTMLInputElement;
  if (t.dataset.field === 'name') ui.seats[Number(t.dataset.i)].name = t.value; // 再描画しない(入力フォーカス維持)
}

function onStationTap(id: number): void {
  const g = ui.game;
  // 地名のあるマップでは、どの地点をタップしても地名と読みが見られる(公開されている情報だけ)
  if (hasNames(ui.board)) ui.inspect = id;
  if (!g || ui.thinking || g.winner) return render();
  const p = g.players[g.turn];
  if (p.isBot || ui.holder !== g.turn) return;
  const moves = legalMoves(g, ui.board, g.turn);
  ui.selected = moves.some((m) => m.to === id) ? id : null;
  render();
}

// ---------------------------------------------------------------- 描画

/** 逃走者本人(人間)が、自分の位置を見ている画面か */
function isPrivateView(): boolean {
  const g = ui.game;
  if (ui.screen !== 'play' || !g || ui.thinking) return false;
  const cur = g.players[g.turn];
  return cur.role === 'fugitive' && !cur.isBot && ui.holder === g.turn;
}

/** 直前に描画した画面が、逃走者本人の画面だったか */
let wasPrivateView = false;

function render(): void {
  const wrap = root.querySelector('.board-wrap') as HTMLElement | null;
  const keep = wrap ? { l: wrap.scrollLeft, t: wrap.scrollTop } : null;
  // 逃走者本人の画面は、自分の駅を中心にスクロールしてある。そこから他の人にも見える画面へ切り替えるとき、
  // そのスクロール位置を引き継ぐと「どの列にいたか」が分かってしまうので、盤面の中央に戻す。
  const nowPrivate = isPrivateView();
  const leavingPrivate = wasPrivateView && !nowPrivate;
  wasPrivateView = nowPrivate;
  switch (ui.screen) {
    case 'setup':
      root.innerHTML = setupHtml();
      break;
    case 'handoff':
      root.innerHTML = handoffHtml();
      break;
    case 'play':
      root.innerHTML = playHtml();
      break;
    case 'result':
      root.innerHTML = resultHtml();
      break;
  }
  const w = root.querySelector('.board-wrap') as HTMLElement | null;
  if (w) {
    const st = ui.centerOn !== null ? ui.board.stations.find((x) => x.id === ui.centerOn) : undefined;
    const target = nextScroll({
      centerOn: st ? { x: st.x, y: st.y } : null,
      leavingPrivate,
      keep: keep ? { left: keep.l, top: keep.t } : null,
      scrollWidth: w.scrollWidth,
      scrollHeight: w.scrollHeight,
      clientWidth: w.clientWidth,
      clientHeight: w.clientHeight,
    });
    ui.centerOn = null;
    if (target) {
      w.scrollLeft = target.left;
      w.scrollTop = target.top;
    }
  }
}
