/**
 * オンライン対戦の画面の進行(コントローラ)。ゲームの正しい状態はサーバーだけが持ち、この端末は
 * 「届いたデータ(ServerView)を表示する」「手や操作を POST する」だけ。
 *
 *  ・盤面と結果は、1台の端末で遊ぶときと同じ playViewHtml / resultViewHtml で描く(toView.ts で変換)
 *  ・各自の端末なので中継画面はない。逃走者の秘密は、サーバーが逃走者本人の端末にだけ送ってくる
 *  ・クリックは app.ts と同じく、ルート要素で data-act / data-station を見て振り分ける
 *  ・トークンは URL の # のあとにだけ置く(tokens.ts)。端末には何も保存しない
 */
import type { SeatView, ServerView } from '../../../server/core/protocol';
import { MAX_SEATS, MIN_SEATS } from '../../game/config';
import type { Difficulty, Role, SeatConfig, TicketKind } from '../../game/types';
import { getMap } from '../../maps';
import { esc, hasNames, roleLabel } from '../format';
import { playViewHtml } from '../screens/playScreen';
import { resultViewHtml } from '../screens/resultScreen';
import { nextScroll } from '../scroll';
import { Net } from './net';
import { hostPanelHtml, lobbyHtml, seatConfigs } from './screens/lobbyScreen';
import { type ClientUi, toPlayView, toResultView } from './toView';
import { type Tokens, buildFragment, tokensFromUrl } from './tokens';

const BASE_TITLE = '追跡ゲーム';
const TURN_TITLE = '【あなたの番】';

let root: HTMLElement;
let net: Net;
let tokens: Tokens = { seat: null, admin: null };
let view: ServerView | null = null;
let lastJson = '';
let online = true;

const c: ClientUi = {
  doubleArmed: false,
  selected: null,
  inspect: null,
  hint: false,
  zoom: window.innerWidth < 700 ? 2 : 1,
  showNames: window.innerWidth >= 700,
  showRules: false,
};

/** ロビーなどの、画面だけの状態 */
const lobby = {
  picking: null as number | null,
  nameDraft: '',
  reissued: null as { seat: number; url: string } | null,
};
let message: string | null = null;
let busy = false;
let wasMyTurn = false;
let lastSeq = -1;
let lastScreen = '';
/** 次の描画で中心に表示する駅 */
let centerOn: number | null = null;

export function startOnlineApp(el: HTMLElement): void {
  root = el;
  const u = tokensFromUrl(location.search, location.hash);
  tokens = u.tokens;
  // 管理用トークン(?admin=)は URL から消して # のあとに移す
  history.replaceState(null, '', `${location.pathname}${u.search}${u.hash}`);
  root.addEventListener('click', (e) => void onClick(e));
  root.addEventListener('change', (e) => void onChange(e));
  root.addEventListener('input', onInput);
  root.addEventListener('keydown', onKeydown);
  window.addEventListener('hashchange', onHashChange);
  net = new Net(viewToken(), {
    onView,
    onStatus: (on) => {
      online = on;
      render();
    },
  });
  render();
  net.start();
}

/** 見るときに使うトークン(席があれば席のもの。ホストだけなら管理用) */
const viewToken = (): string | null => tokens.seat ?? tokens.admin;

function saveTokens(next: Tokens): void {
  tokens = next;
  history.replaceState(null, '', `${location.pathname}${location.search}${buildFragment(tokens)}`);
  net.setToken(viewToken());
}

function onHashChange(): void {
  const u = tokensFromUrl('', location.hash);
  if (u.tokens.seat === tokens.seat && u.tokens.admin === tokens.admin) return;
  tokens = u.tokens;
  net.setToken(viewToken());
}

// ---------------------------------------------------------------- 受信

function onView(v: ServerView): void {
  // 席のトークンで見ているのに席がない = 参加が取り消された・URLが作り直された
  if (tokens.seat && v.you.seat === null) {
    message = 'この端末の参加は取り消されたか、参加用のURLが作り直されました。もう一度席を選んでください。';
    saveTokens({ ...tokens, seat: null });
    return;
  }
  if (!tokens.seat && tokens.admin && !v.you.admin) {
    message = '管理用のURLが正しくありません。';
    saveTokens({ ...tokens, admin: null });
    return;
  }
  const json = JSON.stringify(v);
  if (json === lastJson) return;
  lastJson = json;
  view = v;
  const g = v.game;
  const myTurn = !!g?.myTurn;
  if (v.seq !== lastSeq || !myTurn) {
    c.selected = null;
    if (!myTurn || !g?.canDouble) c.doubleArmed = false;
  }
  if (v.seq !== lastSeq) c.inspect = null;
  lastSeq = v.seq;
  if (myTurn && !wasMyTurn) {
    centerOn = g!.secret ? g!.secret.pos : (g!.pub.players[g!.pub.turn]?.pos ?? null);
    if ('vibrate' in navigator) {
      try {
        navigator.vibrate(200);
      } catch {
        // 振動できない端末は何もしない
      }
    }
  }
  wasMyTurn = myTurn;
  if (v.phase !== 'lobby') lobby.picking = null;
  document.title = myTurn ? `${TURN_TITLE}${BASE_TITLE}` : BASE_TITLE;
  render();
}

// ---------------------------------------------------------------- 操作

async function onClick(e: Event): Promise<void> {
  const t = e.target as HTMLElement;
  const stEl = t.closest('[data-station]') as HTMLElement | null;
  if (stEl && view?.game && view.phase === 'playing') return onStationTap(Number(stEl.dataset.station));
  const btn = t.closest('[data-act]') as HTMLElement | null;
  if (!btn || (btn as HTMLButtonElement).disabled) return;
  const act = btn.dataset.act!;
  const i = Number(btn.dataset.i);
  switch (act) {
    case 'mode':
      return sendMove(btn.dataset.mode as TicketKind);
    case 'cancel':
      c.selected = null;
      break;
    case 'double':
      c.doubleArmed = !c.doubleArmed;
      break;
    case 'rules':
      c.showRules = !c.showRules;
      break;
    case 'hint':
      c.hint = !c.hint;
      break;
    case 'names':
      c.showNames = !c.showNames;
      break;
    case 'zoom-in':
      c.zoom = Math.min(3, c.zoom + 0.5);
      break;
    case 'zoom-out':
      c.zoom = Math.max(1, c.zoom - 0.5);
      break;
    case 'pick':
      lobby.picking = i;
      message = null;
      render();
      (root.querySelector('[data-field="claim-name"]') as HTMLInputElement | null)?.focus();
      return;
    case 'unpick':
      lobby.picking = null;
      break;
    case 'claim':
      return claim(i);
    case 'start':
    case 'reset':
    case 'again':
      await admin(act, {});
      return;
    case 'release':
    case 'botify':
      await admin(act, { seat: i });
      return;
    case 'reissue': {
      const r = await admin('reissue', { seat: i });
      if (r && typeof r.token === 'string') {
        lobby.reissued = { seat: i, url: `${location.origin}${location.pathname}${buildFragment({ seat: r.token, admin: null })}` };
        render();
      }
      return;
    }
    case 'add-human':
    case 'add-bot': {
      if (!view || view.seats.length >= MAX_SEATS) return;
      const bot = act === 'add-bot';
      const seats = seatConfigs(view.seats);
      const n = seats.filter((s) => s.isBot === bot).length + 1;
      seats.push({ name: bot ? `Bot${n}` : `プレイヤー${n}`, isBot: bot, role: 'chaser', difficulty: 'normal' });
      return setup({ seats });
    }
    case 'del-seat': {
      if (!view || view.seats.length <= MIN_SEATS) return;
      const seats = seatConfigs(view.seats);
      seats.splice(i, 1);
      return setup({ seats });
    }
  }
  render();
}

function onStationTap(id: number): void {
  const g = view!.game!;
  const board = getMap(view!.mapId).board;
  if (hasNames(board)) c.inspect = id;
  if (g.myTurn && !busy) c.selected = g.moves.some((m) => m.to === id) ? id : null;
  render();
}

async function onChange(e: Event): Promise<void> {
  const t = e.target as HTMLSelectElement;
  const field = t.dataset.field;
  if (!field || !view || !tokens.admin) return;
  if (field === 'map') return setup({ mapId: t.value });
  const i = Number(t.dataset.i);
  const seats = seatConfigs(view.seats);
  const s = seats[i];
  if (!s) return;
  if (field === 'kind') {
    s.isBot = t.value === 'bot';
    if (/^(Bot|プレイヤー)\d+$/.test(s.name) || s.isBot) {
      const n = seats.filter((x, j) => j !== i && x.isBot === s.isBot).length + 1;
      s.name = s.isBot ? `Bot${n}` : `プレイヤー${n}`;
    }
  } else if (field === 'role') {
    s.role = t.value as Role;
    if (s.role === 'fugitive') {
      seats.forEach((o, j) => j !== i && o.role === 'fugitive' && (o.role = 'chaser')); // 逃走者は1席だけ
      if (s.difficulty === 'hard') s.difficulty = 'normal'; // 逃走者Botに「つよい」はない
    }
  } else if (field === 'difficulty') s.difficulty = t.value as Difficulty;
  else return;
  return setup({ seats });
}

function onInput(e: Event): void {
  const t = e.target as HTMLInputElement;
  if (t.dataset.field === 'claim-name') lobby.nameDraft = t.value; // 再描画しない(入力を邪魔しない)
}

function onKeydown(e: KeyboardEvent): void {
  const t = e.target as HTMLElement;
  if (e.key === 'Enter' && t.dataset.field === 'claim-name' && lobby.picking !== null) {
    e.preventDefault();
    void claim(lobby.picking);
  }
}

async function claim(seat: number): Promise<void> {
  if (busy || tokens.seat) return;
  busy = true;
  render();
  const r = await net.post('api/claim', { seat, name: lobby.nameDraft });
  busy = false;
  if (r.status === 200 && typeof r.body?.token === 'string') {
    lobby.picking = null;
    message = null;
    saveTokens({ ...tokens, seat: r.body.token });
  } else {
    message = r.status === 0 ? 'サーバーにつながりませんでした。' : typeof r.body?.error === 'string' ? r.body.error : '参加できませんでした。';
    await net.refresh();
  }
  render();
}

async function sendMove(mode: TicketKind): Promise<void> {
  const g = view?.game;
  if (busy || !view || !g?.myTurn || c.selected === null || !tokens.seat) return;
  const body: Record<string, unknown> = { token: tokens.seat, to: c.selected, mode, seq: view.seq };
  if (c.doubleArmed) body.double = true; // 2×カードの宣言は、続けて動く1手目に付ける。2手目は普通に送る
  busy = true;
  c.selected = null;
  c.doubleArmed = false;
  message = null;
  render();
  const r = await net.post('api/move', body);
  busy = false;
  if (r.status === 400) message = 'その手は指せません。';
  else if (r.status === 0) message = '送信できませんでした。通信を確かめてください。';
  // 204(受け付けた)・409(画面が古い・番ではない)は、最新のデータを取り直すだけ
  await net.refresh();
  render();
}

/** 管理操作。成功したら返事の本文、失敗したらお知らせを出して null */
async function admin(op: string, extra: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  if (!tokens.admin || busy) return null;
  busy = true;
  render();
  const r = await net.post(`api/admin/${op}`, { token: tokens.admin, ...extra });
  busy = false;
  if (r.status === 403) {
    message = '管理用のURLが正しくありません。';
    saveTokens({ ...tokens, admin: null });
  } else if (r.status !== 200) {
    message = r.status === 0 ? 'サーバーにつながりませんでした。' : typeof r.body?.error === 'string' ? r.body.error : '操作できませんでした。';
  } else {
    message = null;
    if (op !== 'reissue') lobby.reissued = null;
  }
  await net.refresh();
  render();
  return r.status === 200 ? r.body : null;
}

async function setup(opts: { mapId?: string; seats?: SeatConfig[] }): Promise<void> {
  await admin('setup', opts);
}

// ---------------------------------------------------------------- 描画

function joinUrl(): string {
  return `${location.origin}${location.pathname}`;
}

/** 画面の上の、自分がだれかの表示 */
function youBarHtml(v: ServerView): string {
  const s: SeatView | undefined = v.you.seat !== null ? v.seats[v.you.seat] : undefined;
  const who = s ? `あなた: <b>${esc(s.name)}</b>(${roleLabel(s.role)})` : tokens.admin ? 'ホスト(観戦)' : '観戦中';
  const turn = v.game?.myTurn ? '<span class="tag me">あなたの番です</span>' : '';
  return `<div class="online-bar">${who} ${turn}${message ? `<span class="bar-msg">${esc(message)}</span>` : ''}</div>`;
}

function bannerHtml(): string {
  return online ? '' : '<div class="net-banner" role="status">サーバーとの接続が切れています。再接続しています…</div>';
}

function resultActions(): string {
  if (!tokens.admin) return '<p class="note">ホストが次のゲームを始めるのを待っています。</p>';
  return `<button class="btn primary big" data-act="again">もう一度(同じ席で)</button>
      <button class="btn" data-act="reset">ロビーに戻る</button>`;
}

function screenHtml(v: ServerView | null): { name: string; html: string } {
  if (!v) return { name: 'loading', html: '<main class="screen lobby"><h1>追跡ゲーム <small>オンライン対戦</small></h1><p class="lead">サーバーに接続しています…</p></main>' };
  if (v.phase === 'lobby' || !v.game) {
    return {
      name: 'lobby',
      html: lobbyHtml({ view: v, admin: !!tokens.admin, picking: lobby.picking, nameDraft: lobby.nameDraft, joinUrl: joinUrl(), reissued: lobby.reissued, message, busy, showRules: c.showRules }),
    };
  }
  const host = tokens.admin ? hostPanelHtml(v) : '';
  if (v.phase === 'ended') {
    const rv = toResultView(v, c);
    if (rv) return { name: 'result', html: youBarHtml(v) + resultViewHtml(rv, resultActions()) + host };
  }
  return { name: 'play', html: youBarHtml(v) + playViewHtml(toPlayView(v, c)) + host };
}

function render(): void {
  // 入力中の欄(名前など)は、描き直してもそのまま入力を続けられるようにする
  const active = document.activeElement as HTMLInputElement | null;
  const focus =
    active && root.contains(active) && active.dataset?.field
      ? { field: active.dataset.field, i: active.dataset.i, start: active.selectionStart ?? null, end: active.selectionEnd ?? null }
      : null;
  const wrap = root.querySelector('.board-wrap') as HTMLElement | null;
  const keep = wrap ? { left: wrap.scrollLeft, top: wrap.scrollTop } : null;
  const s = screenHtml(view);
  const prevScreen = lastScreen;
  // 盤面の画面に入ったとき、逃走者本人の端末は自分の駅を中心にする
  if (s.name === 'play' && lastScreen !== 'play' && view?.game?.secret) centerOn = view.game.secret.pos;
  lastScreen = s.name;
  root.innerHTML = bannerHtml() + s.html;
  if (focus) {
    const sel = `[data-field="${focus.field}"]${focus.i !== undefined ? `[data-i="${focus.i}"]` : ''}`;
    const el = root.querySelector(sel) as HTMLInputElement | null;
    if (el) {
      el.focus();
      if (el instanceof HTMLInputElement && focus.start !== null) el.setSelectionRange(focus.start, focus.end ?? focus.start);
    }
  }
  const w = root.querySelector('.board-wrap') as HTMLElement | null;
  if (w && view) {
    const board = getMap(view.mapId).board;
    const st = centerOn !== null ? board.stations.find((x) => x.id === centerOn) : undefined;
    const target = nextScroll({
      centerOn: st ? { x: st.x, y: st.y } : null,
      leavingPrivate: false, // 各自の端末なので、他の人に画面を渡すことはない
      keep: prevScreen === s.name ? keep : null,
      scrollWidth: w.scrollWidth,
      scrollHeight: w.scrollHeight,
      clientWidth: w.clientWidth,
      clientHeight: w.clientHeight,
    });
    centerOn = null;
    if (target) {
      w.scrollLeft = target.left;
      w.scrollTop = target.top;
    }
  }
}
