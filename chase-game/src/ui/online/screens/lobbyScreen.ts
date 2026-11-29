/**
 * オンライン対戦のロビー(対戦前に席を選ぶ画面)と、ホスト用の操作欄。DOMに触れない純粋な関数。
 *
 *  ・だれでも: 席の一覧を見て、空いている人間の席をタップし、名前を入れて参加する
 *  ・ホスト(管理用URLで開いた人): マップ・席の人間/Bot・難易度・役割を決め、全員そろったら開始する。
 *    参加の取り消し・参加用URLの作り直し、対戦中に止まった席をBotに替える、もできる
 *
 * 席の名前は利用者の入力なので、必ず esc() してから埋め込む(サーバーでも記号は取り除いているが、頼らない)。
 */
import type { SeatView, ServerView } from '../../../../server/core/protocol';
import { MAX_SEATS, MIN_SEATS } from '../../../game/config';
import { validateSeats } from '../../../game/rules';
import type { SeatConfig } from '../../../game/types';
import { MAPS, getMap } from '../../../maps';
import { esc, roleLabel } from '../../format';
import { rulesModalHtml } from '../../rulesText';

export interface LobbyInput {
  view: ServerView;
  /** 管理用トークンを持っているか(ホストか) */
  admin: boolean;
  /** 参加しようとして選んでいる席(名前の入力欄を出す) */
  picking: number | null;
  /** 入力中の名前 */
  nameDraft: string;
  /** 参加用のURL(トークンなし) */
  joinUrl: string;
  /** 作り直した参加用のURL(ホストに見せる) */
  reissued: { seat: number; url: string } | null;
  /** 短いお知らせ(エラーなど。エスケープ前の文) */
  message: string | null;
  busy: boolean;
  showRules: boolean;
}

/** この端末だけを指すURLか(localhost など。Tailscale の仲間の端末からは開けない) */
export function isLoopbackUrl(url: string): boolean {
  try {
    const h = new URL(url).hostname;
    return h === 'localhost' || h === '[::1]' || h === '::1' || /^127\./.test(h);
  } catch {
    return false;
  }
}

/** 名前の最大文字数(サーバーの NAME_MAX と同じ) */
export const NAME_INPUT_MAX = 16;

const diffLabel = { easy: 'かんたん', normal: 'ふつう', hard: 'つよい' } as const;

/** 席の一覧から、サーバーに送る席の設定を作る */
export function seatConfigs(seats: readonly SeatView[]): SeatConfig[] {
  return seats.map((s) => ({ name: s.name, isBot: s.isBot, role: s.role, difficulty: s.difficulty }));
}

/** 開始できるか: 人間の席が全部埋まっていて、席の組み合わせが正しい */
export function canStart(seats: readonly SeatView[]): boolean {
  return seats.every((s) => s.isBot || s.claimed) && validateSeats(seatConfigs(seats)).length === 0;
}

/** 席の状態の短い表示 */
function statusHtml(s: SeatView, you: number | null): string {
  if (s.isBot) return '<span class="tag bot">Bot</span>';
  if (!s.claimed) return '<span class="tag open">空き</span>';
  const me = s.seat === you ? '<span class="tag me">あなた</span>' : '';
  return `${me}<span class="tag ${s.connected ? 'on' : 'off'}">${s.connected ? '接続中' : '未接続'}</span>`;
}

/** ホストが席の設定を変える欄(設定画面の部品と同じ並び) */
function adminSeatControls(s: SeatView, count: number): string {
  const i = s.seat;
  return `<div class="oseat-admin">
        <select data-field="kind" data-i="${i}" aria-label="席${i + 1}は人間かBotか">
          <option value="human"${s.isBot ? '' : ' selected'}>人間</option>
          <option value="bot"${s.isBot ? ' selected' : ''}>Bot</option>
        </select>
        <select data-field="role" data-i="${i}" aria-label="席${i + 1}の役割">
          <option value="fugitive"${s.role === 'fugitive' ? ' selected' : ''}>逃走者</option>
          <option value="chaser"${s.role === 'chaser' ? ' selected' : ''}>追跡者</option>
        </select>
        ${
          s.isBot
            ? `<select data-field="difficulty" data-i="${i}" aria-label="席${i + 1}の難易度">
          <option value="easy"${s.difficulty === 'easy' ? ' selected' : ''}>かんたん</option>
          <option value="normal"${s.difficulty === 'normal' ? ' selected' : ''}>ふつう</option>
          ${s.role === 'chaser' ? `<option value="hard"${s.difficulty === 'hard' ? ' selected' : ''}>つよい</option>` : ''}
        </select>`
            : ''
        }
        ${s.claimed ? `<button class="btn small" data-act="reissue" data-i="${i}">URLを作り直す</button><button class="btn small danger" data-act="release" data-i="${i}">参加を取り消す</button>` : ''}
        <button class="btn small danger" data-act="del-seat" data-i="${i}" ${count <= MIN_SEATS ? 'disabled' : ''} aria-label="席${i + 1}を削除">削除</button>
      </div>`;
}

function seatRowHtml(inp: LobbyInput, s: SeatView): string {
  const { view, admin } = inp;
  const you = view.you.seat;
  const canPick = you === null && !s.isBot && !s.claimed && !inp.busy;
  const name = s.isBot ? `${esc(s.name)} <small>(${diffLabel[s.difficulty]})</small>` : s.claimed ? esc(s.name) : '<span class="muted">(だれでも参加できます)</span>';
  let join = '';
  if (inp.picking === s.seat && canPick) {
    join = `<div class="join-form">
        <label>名前 <input class="seat-name" type="text" maxlength="${NAME_INPUT_MAX}" value="${esc(inp.nameDraft)}" data-field="claim-name" autocomplete="nickname" enterkeyhint="done" aria-label="あなたの名前" /></label>
        <div class="row"><button class="btn primary" data-act="claim" data-i="${s.seat}">この席で参加する</button><button class="btn" data-act="unpick">やめる</button></div>
      </div>`;
  } else if (canPick) {
    join = `<button class="btn primary small" data-act="pick" data-i="${s.seat}">この席に参加</button>`;
  }
  return `<div class="oseat${s.seat === you ? ' mine' : ''}${s.role === 'fugitive' ? ' fugitive' : ''}" data-seat="${s.seat}">
      <div class="oseat-head"><b class="seat-no">席${s.seat + 1}</b><span class="role ${s.role}">${roleLabel(s.role)}</span>${statusHtml(s, you)}</div>
      <div class="oseat-name">${name}</div>
      ${join}
      ${admin ? adminSeatControls(s, view.seats.length) : ''}
    </div>`;
}

/** 作り直した参加用URLの表示。localhost で開いているときは、# 以降だけを見せて付け足し方を案内する */
function reissuedHtml(r: { seat: number; url: string }, loopback: boolean): string {
  const head = `席${r.seat + 1}の新しい参加用URLです。その人にだけ送ってください(古いURLは使えなくなりました)。`;
  if (!loopback) return `<p class="reissued">${head}<br><code>${esc(r.url)}</code></p>`;
  const frag = r.url.slice(r.url.indexOf('#'));
  return `<p class="reissued">${head}<br>サーバーのコンソールに表示された参加用のURLの後ろに、次の文字を付けて送ります:<br><code>${esc(frag)}</code></p>`;
}

function mapPickerHtml(mapId: string): string {
  const options = MAPS.map((m) => `<option value="${esc(m.board.id)}"${m.board.id === mapId ? ' selected' : ''}>${esc(m.board.title)}</option>`).join('');
  return `<label class="map-pick">マップ <select data-field="map" aria-label="マップ">${options}</select></label>`;
}

export function lobbyHtml(inp: LobbyInput): string {
  const { view, admin } = inp;
  const map = getMap(view.mapId);
  const mine = view.you.seat !== null ? view.seats[view.you.seat] : undefined;
  const ready = canStart(view.seats);
  const errors = validateSeats(seatConfigs(view.seats));
  const waitingSeats = view.seats.filter((s) => !s.isBot && !s.claimed).map((s) => `席${s.seat + 1}`);
  const youHtml = mine
    ? `<p class="you-are">あなたは <b>席${mine.seat + 1}・${roleLabel(mine.role)}</b>(${esc(mine.name)})で参加しています。ホストが開始するまでお待ちください。<br><small>このページを再読み込みしても同じ席に戻れます。このページのURLは他の人に送らないでください。</small></p>`
    : `<p class="you-are">空いている「人間」の席を選んで参加してください。</p>`;
  const adminHtml = admin
    ? `<section class="card host">
      <h2>ホストの操作</h2>
      ${mapPickerHtml(view.mapId)}
      <p class="note">${esc(map.subtitle)}</p>
      <div class="row">
        <button class="btn small" data-act="add-human" ${view.seats.length >= MAX_SEATS ? 'disabled' : ''}>＋人間の席</button>
        <button class="btn small" data-act="add-bot" ${view.seats.length >= MAX_SEATS ? 'disabled' : ''}>＋Botの席</button>
      </div>
      ${errors.length ? `<ul class="errors">${errors.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${inp.reissued ? reissuedHtml(inp.reissued, isLoopbackUrl(inp.joinUrl)) : ''}
      <div class="row center">
        <button class="btn primary big" data-act="start" ${ready && !inp.busy ? '' : 'disabled'}>ゲーム開始</button>
      </div>
      <p class="note">${ready ? '全員そろいました。' : waitingSeats.length ? `${waitingSeats.join('・')}の参加を待っています。` : ''}人間の席が全部埋まると開始できます。</p>
    </section>`
    : '';
  return `
  <main class="screen lobby">
    <h1>追跡ゲーム <small>オンライン対戦</small></h1>
    <p class="lead">マップ: <b>${esc(map.board.title)}</b></p>
    ${inp.message ? `<p class="message" role="status">${esc(inp.message)}</p>` : ''}
    ${youHtml}
    <section class="card">
      <h2>席</h2>
      <div class="oseats">${view.seats.map((s) => seatRowHtml(inp, s)).join('')}</div>
    </section>
    ${adminHtml}
    <section class="card join-hint">
      <h2>参加のしかた</h2>
      ${
        isLoopbackUrl(inp.joinUrl)
          ? '<p>同じ Tailscale のネットワークにいる端末で、サーバーを起動した画面(コンソール)に表示された「参加用のURL」(100.で始まるアドレスか、MagicDNS の名前)を開いて席を選びます。<br><small>このページの localhost のURLは、この PC でしか開けません。</small></p>'
          : `<p>同じ Tailscale のネットワークにいる端末で、次のURLを開いて席を選びます。</p>
      <p><code>${esc(inp.joinUrl)}</code></p>`
      }
      <p class="note">席に参加すると、URLの「#」のあとに参加用の印が付きます。その状態のURLは自分専用です。</p>
    </section>
    <div class="row center"><button class="btn" data-act="rules">ルールを見る</button></div>
    ${rulesModalHtml(inp.showRules, map.board, map)}
  </main>`;
}

/** 対戦中・対戦後に、ホストにだけ出す操作欄 */
export function hostPanelHtml(view: ServerView): string {
  const rows = view.seats
    .filter((s) => s.player !== null)
    .map((s) => {
      const human = !s.isBot;
      return `<li><b>席${s.seat + 1}</b> ${esc(s.name)}(${roleLabel(s.role)}) ${s.isBot ? '<span class="tag bot">Bot</span>' : `<span class="tag ${s.connected ? 'on' : 'off'}">${s.connected ? '接続中' : '未接続'}</span>`}${
        human && view.phase === 'playing' && !view.game?.final ? ` <button class="btn small danger" data-act="botify" data-i="${s.seat}">Botに交代</button>` : ''
      }</li>`;
    })
    .join('');
  return `<section class="screen host-panel"><div class="card host">
    <h2>ホストの操作</h2>
    <ul class="host-seats">${rows}</ul>
    <p class="note">つながらなくなった人の席は「Botに交代」で進められます(このゲームの間だけ)。</p>
    <div class="row"><button class="btn small danger" data-act="reset">ロビーに戻る(対戦をやめる)</button></div>
  </div></section>`;
}
