/**
 * 対戦中の画面(盤面・移動ログ・プレイヤー一覧・行動ログ)。
 *
 * 隠し情報のルール:
 *  ・画面は PlayView(view.ts)だけから作る。盤面には publicState() を通した状態だけを渡す。
 *  ・逃走者の位置・チケットは、「逃走者本人(人間)の手番」のときだけ secret として見せる。
 */
import { possibleFugitiveStations } from '../../game/bot';
import type { Board, GameState } from '../../game/types';
import { renderBoardSvg } from '../boardView';
import { chaserColor, chipsHtml, dispName, esc, hasNames, modeLabel, roleLabel, shortLabel, stationLabel, stationWithKana } from '../format';
import { layoutLabels } from '../labels';
import { rulesModalHtml } from '../rulesText';
import { ui } from '../state';
import { type FugitiveSecret, type PlayView, localView } from '../view';

/** 逃走者の移動記録(公開情報) */
export function logViewHtml(board: Board, g: GameState): string {
  const cells: string[] = [];
  for (let r = 1; r <= g.maxRounds; r++) {
    const e = g.log[r - 1];
    const reveal = g.revealRounds.includes(r);
    const body = e ? `${shortLabel(board, e.mode)}${e.revealedPos !== null ? `<br>${stationLabel(board, e.revealedPos)}` : ''}` : reveal ? '公開' : '・';
    // 手数(逃走者の記録の番号)で並べる。2×カードの手には「2×」の印、いま記録される手には太枠
    cells.push(
      `<div class="log-cell ${e ? `used ${e.mode}` : 'future'}${reveal ? ' reveal' : ''}${e?.double ? ' dbl' : ''}${r === g.log.length + 1 ? ' now' : ''}"><span class="log-r">${r}${e?.double ? '<i class="dbl-mark">2×</i>' : ''}</span><span class="log-body">${body}</span></div>`,
    );
  }
  return `<div class="log">${cells.join('')}</div>`;
}
export function logHtml(g: GameState): string {
  return logViewHtml(ui.board, g);
}
/** プレイヤー一覧。逃走者の欄は、secret があるとき(逃走者本人の画面)だけ中身を見せる */
function playersHtml(board: Board, pub: GameState, secret: FugitiveSecret | null): string {
  return pub.players
    .map((p, i) => {
      const cur = i === pub.turn ? ' current' : '';
      if (p.role === 'fugitive') {
        return `<div class="pl fugitive${cur}"><b>逃走者 ${dispName(pub, i)}</b>${
          secret
            ? `<span> 現在地: ${stationLabel(board, secret.pos)}</span><div>${chipsHtml(board, secret.tickets, true)}<span class="chip dbl">2×カード ${secret.doubleCards}</span></div>`
            : '<span> 位置・チケット: 非公開</span>'
        }</div>`;
      }
      return `<div class="pl chaser${cur}"><span class="dot" style="background:${chaserColor(i)}">${i}</span><b>${dispName(pub, i)}</b><span> ${stationLabel(board, p.pos)}</span><div>${chipsHtml(board, p.tickets)}</div></div>`;
    })
    .join('');
}
/** 1台の端末で遊ぶときの対戦画面(ui から作る) */
export function playHtml(): string {
  return playViewHtml(localView(ui));
}

export function playViewHtml(v: PlayView): string {
  const { board, pub, secret, moves } = v;
  const cur = pub.players[pub.turn];
  // 手段ボタンに出す残り枚数。逃走者本人の画面では秘密の枚数、追跡者は公開されている枚数
  const tickets = secret ? secret.tickets : cur.tickets;
  const targets = new Set(moves.map((m) => m.to));
  const candidates = v.hint && v.myTurn && cur.role === 'chaser' ? possibleFugitiveStations(pub, board) : undefined;
  const svg = renderBoardSvg({
    board,
    background: v.map.background(),
    pub,
    secretFugitivePos: secret ? secret.pos : null,
    debugPos: v.localDebugPos,
    targets,
    selected: v.selected,
    candidates,
    labels: hasNames(board) && v.showNames ? layoutLabels(board) : undefined,
  });
  let action: string;
  if (v.thinking) {
    action = `<div class="action wait">${v.turnName} が考えています…</div>`;
  } else if (!v.myTurn) {
    // オンライン対戦で、他の人の番を待っているとき(1台の端末では中継画面を挟むので、ここには来ない)
    action = `<div class="action wait">${pub.winner ? '勝敗が決まりました。結果を表示します…' : `${v.turnName} さんの番です。待っています…`}</div>`;
  } else if (v.selected !== null) {
    const opts = moves.filter((m) => m.to === v.selected);
    const armed = v.doubleArmed ? '【2×カード】' : '';
    action = `<div class="action"><div>${armed}${stationLabel(board, v.selected)}へ、どの手段で移動しますか?</div><div class="row">${opts
      .map((m) =>
        m.mode === 'black'
          ? `<button class="btn mode black" data-act="mode" data-mode="black">ブラックチケットで移動<small>手段を隠す・船にも乗れる / 残り${tickets.black}</small></button>`
          : `<button class="btn mode ${m.mode}" data-act="mode" data-mode="${m.mode}">${modeLabel(board, m.mode)}で移動<small>残り${tickets[m.mode]}</small></button>`,
      )
      .join('')}<button class="btn" data-act="cancel">やめる</button></div></div>`;
  } else {
    // 2×カードは逃走者本人の画面でだけ出す(残り枚数が秘密のため)
    let extra = '';
    if (secret && v.pendingDouble) extra = '<div class="double-note">2×カードの2手目です。もう一度、移動先を選んでください。</div>';
    else if (secret && v.canDouble) {
      extra = `<div class="row"><button class="btn small double${v.doubleArmed ? ' on' : ''}" data-act="double">2×カード${v.doubleArmed ? 'を使う(取り消す)' : 'を使う'}(残り${secret.doubleCards})</button></div>`;
    }
    action = `<div class="action"><b>${esc(cur.name)}さん(${roleLabel(cur.role)})の番です。</b> 光っている駅をタップして移動先を選びます。${extra}</div>`;
  }
  // 地名のあるマップで、タップした地点の地名と読み(公開されている情報だけ)
  const inspect =
    hasNames(board) && v.inspect !== null
      ? `<div class="action inspect">📍 ${esc(stationWithKana(board, v.inspect))}</div>`
      : '';
  const nextReveal = pub.revealRounds.find((r) => r > pub.log.length);
  return `
  <main class="screen play">
    <header class="topbar">
      <div class="round">記録 <b>${pub.log.length}</b> / ${pub.maxRounds}手 <small>(ラウンド${pub.round}${nextReveal ? ` / 次の位置公開: ${nextReveal}手目` : ''})</small></div>
      <div class="tools">
        ${v.myTurn && cur.role === 'chaser' ? `<button class="btn small${v.hint ? ' on' : ''}" data-act="hint">推理ヒント${v.hint ? 'ON' : 'OFF'}</button>` : ''}
        ${hasNames(board) ? `<button class="btn small${v.showNames ? ' on' : ''}" data-act="names">地名${v.showNames ? 'ON' : 'OFF'}</button>` : ''}
        <button class="btn small" data-act="zoom-out" aria-label="縮小">－</button>
        <button class="btn small" data-act="zoom-in" aria-label="拡大">＋</button>
        <button class="btn small" data-act="rules">ルール</button>
      </div>
    </header>
    ${action}
    ${inspect}
    <div class="board-wrap"><div class="board-inner" style="width:${v.zoom * 100}%">${svg}</div></div>
    <div class="legend"><span class="chip taxi">${modeLabel(board, 'taxi')}(黄)</span><span class="chip bus">${modeLabel(board, 'bus')}(緑)</span><span class="chip metro">${modeLabel(board, 'metro')}(赤)</span><span class="chip ferry">船(黒の点線)=ブラックのみ</span><span class="chip">紫◇=最後の公開位置</span><span class="chip">★=逃走者の開始候補</span></div>
    <section class="panel"><h2>逃走者の移動(公開情報)</h2>${logViewHtml(board, pub)}</section>
    <section class="panel"><h2>プレイヤー</h2>${playersHtml(board, pub, secret)}</section>
    <section class="panel"><h2>行動ログ</h2><ul class="feed">${v.feed
      .slice(-8)
      .reverse()
      .map((f) => `<li>${f}</li>`)
      .join('')}</ul></section>
    ${rulesModalHtml(v.showRules, board, v.map)}
  </main>`;
}
