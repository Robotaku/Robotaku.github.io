/**
 * 対戦中の画面(盤面・移動ログ・プレイヤー一覧・行動ログ)。
 *
 * 隠し情報のルール:
 *  ・盤面には必ず publicState() を通した状態だけを渡す。
 *  ・逃走者の位置・チケットは、「逃走者本人(人間)の手番」のときだけ secret として見せる。
 */
import { possibleFugitiveStations } from '../../game/bot';
import { canDouble, legalMoves, publicState } from '../../game/rules';
import type { GameState } from '../../game/types';
import { renderBoardSvg } from '../boardView';
import { chaserColor, chipsHtml, dispName, esc, hasNames, modeLabel, roleLabel, shortLabel, stationLabel, stationWithKana } from '../format';
import { layoutLabels } from '../labels';
import { rulesModal } from '../rulesText';
import { currentMap, ui } from '../state';

export function logHtml(g: GameState): string {
  const cells: string[] = [];
  for (let r = 1; r <= g.maxRounds; r++) {
    const e = g.log[r - 1];
    const reveal = g.revealRounds.includes(r);
    const body = e ? `${shortLabel(ui.board, e.mode)}${e.revealedPos !== null ? `<br>${stationLabel(ui.board, e.revealedPos)}` : ''}` : reveal ? '公開' : '・';
    // 手数(逃走者の記録の番号)で並べる。2×カードの手には「2×」の印、いま記録される手には太枠
    cells.push(
      `<div class="log-cell ${e ? `used ${e.mode}` : 'future'}${reveal ? ' reveal' : ''}${e?.double ? ' dbl' : ''}${r === g.log.length + 1 ? ' now' : ''}"><span class="log-r">${r}${e?.double ? '<i class="dbl-mark">2×</i>' : ''}</span><span class="log-body">${body}</span></div>`,
    );
  }
  return `<div class="log">${cells.join('')}</div>`;
}
function playersHtml(g: GameState, secret: boolean): string {
  return g.players
    .map((p, i) => {
      const cur = i === g.turn ? ' current' : '';
      if (p.role === 'fugitive') {
        return `<div class="pl fugitive${cur}"><b>逃走者 ${dispName(g, i)}</b>${
          secret
            ? `<span> 現在地: ${stationLabel(ui.board, p.pos)}</span><div>${chipsHtml(ui.board, p.tickets, true)}<span class="chip dbl">2×カード ${p.doubleCards}</span></div>`
            : '<span> 位置・チケット: 非公開</span>'
        }</div>`;
      }
      return `<div class="pl chaser${cur}"><span class="dot" style="background:${chaserColor(i)}">${i}</span><b>${dispName(g, i)}</b><span> ${stationLabel(ui.board, p.pos)}</span><div>${chipsHtml(ui.board, p.tickets)}</div></div>`;
    })
    .join('');
}
export function playHtml(): string {
  const g = ui.game!;
  const pub = publicState(g);
  const cur = g.players[g.turn];
  const myTurn = !cur.isBot && ui.holder === g.turn && !ui.thinking;
  const secret = myTurn && cur.role === 'fugitive';
  const moves = myTurn ? legalMoves(g, ui.board, g.turn) : [];
  const targets = new Set(moves.map((m) => m.to));
  const candidates = ui.hint && myTurn && cur.role === 'chaser' ? possibleFugitiveStations(pub, ui.board) : undefined;
  const svg = renderBoardSvg({
    board: ui.board,
    background: currentMap().background(),
    pub,
    secretFugitivePos: secret ? cur.pos : null,
    debugPos: ui.debug ? g.players[0].pos : null,
    targets,
    selected: ui.selected,
    candidates,
    labels: hasNames(ui.board) && ui.showNames ? layoutLabels(ui.board) : undefined,
  });
  let action: string;
  if (ui.thinking) {
    action = `<div class="action wait">${dispName(g, g.turn)} が考えています…</div>`;
  } else if (ui.selected !== null) {
    const opts = moves.filter((m) => m.to === ui.selected);
    const armed = ui.doubleArmed ? '【2×カード】' : '';
    action = `<div class="action"><div>${armed}${stationLabel(ui.board, ui.selected)}へ、どの手段で移動しますか?</div><div class="row">${opts
      .map((m) =>
        m.mode === 'black'
          ? `<button class="btn mode black" data-act="mode" data-mode="black">ブラックチケットで移動<small>手段を隠す・船にも乗れる / 残り${cur.tickets.black}</small></button>`
          : `<button class="btn mode ${m.mode}" data-act="mode" data-mode="${m.mode}">${modeLabel(ui.board, m.mode)}で移動<small>残り${cur.tickets[m.mode]}</small></button>`,
      )
      .join('')}<button class="btn" data-act="cancel">やめる</button></div></div>`;
  } else {
    // 2×カードは逃走者本人の画面でだけ出す(残り枚数が秘密のため)
    let extra = '';
    if (secret && g.pendingDouble) extra = '<div class="double-note">2×カードの2手目です。もう一度、移動先を選んでください。</div>';
    else if (secret && canDouble(g)) {
      extra = `<div class="row"><button class="btn small double${ui.doubleArmed ? ' on' : ''}" data-act="double">2×カード${ui.doubleArmed ? 'を使う(取り消す)' : 'を使う'}(残り${cur.doubleCards})</button></div>`;
    }
    action = `<div class="action"><b>${esc(cur.name)}さん(${roleLabel(cur.role)})の番です。</b> 光っている駅をタップして移動先を選びます。${extra}</div>`;
  }
  // 地名のあるマップで、タップした地点の地名と読み(公開されている情報だけ)
  const inspect =
    hasNames(ui.board) && ui.inspect !== null
      ? `<div class="action inspect">📍 ${esc(stationWithKana(ui.board, ui.inspect))}</div>`
      : '';
  const nextReveal = g.revealRounds.find((r) => r > g.log.length);
  return `
  <main class="screen play">
    <header class="topbar">
      <div class="round">記録 <b>${g.log.length}</b> / ${g.maxRounds}手 <small>(ラウンド${g.round}${nextReveal ? ` / 次の位置公開: ${nextReveal}手目` : ''})</small></div>
      <div class="tools">
        ${myTurn && cur.role === 'chaser' ? `<button class="btn small${ui.hint ? ' on' : ''}" data-act="hint">推理ヒント${ui.hint ? 'ON' : 'OFF'}</button>` : ''}
        ${hasNames(ui.board) ? `<button class="btn small${ui.showNames ? ' on' : ''}" data-act="names">地名${ui.showNames ? 'ON' : 'OFF'}</button>` : ''}
        <button class="btn small" data-act="zoom-out" aria-label="縮小">－</button>
        <button class="btn small" data-act="zoom-in" aria-label="拡大">＋</button>
        <button class="btn small" data-act="rules">ルール</button>
      </div>
    </header>
    ${action}
    ${inspect}
    <div class="board-wrap"><div class="board-inner" style="width:${ui.zoom * 100}%">${svg}</div></div>
    <div class="legend"><span class="chip taxi">${modeLabel(ui.board, 'taxi')}(黄)</span><span class="chip bus">${modeLabel(ui.board, 'bus')}(緑)</span><span class="chip metro">${modeLabel(ui.board, 'metro')}(赤)</span><span class="chip ferry">船(黒の点線)=ブラックのみ</span><span class="chip">紫◇=最後の公開位置</span><span class="chip">★=逃走者の開始候補</span></div>
    <section class="panel"><h2>逃走者の移動(公開情報)</h2>${logHtml(pub)}</section>
    <section class="panel"><h2>プレイヤー</h2>${playersHtml(secret ? g : pub, secret)}</section>
    <section class="panel"><h2>行動ログ</h2><ul class="feed">${ui.feed
      .slice(-8)
      .reverse()
      .map((f) => `<li>${f}</li>`)
      .join('')}</ul></section>
    ${rulesModal()}
  </main>`;
}
