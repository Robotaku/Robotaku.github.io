/** 結果画面。ゲーム終了後なので、逃走者の通った道(秘密だった軌跡)を公開してよい。 */
import { renderBoardSvg } from '../boardView';
import { dispName, esc, hasNames, stationWithKana } from '../format';
import { layoutLabels } from '../labels';
import { ui } from '../state';
import { type ResultView, localResultView } from '../view';

/** 1台の端末で遊ぶときの結果画面(ui から作る) */
export function resultHtml(): string {
  return resultViewHtml(localResultView(ui));
}

/** 1台の端末で遊ぶときの、結果画面の下のボタン */
const LOCAL_ACTIONS = `<button class="btn primary big" data-act="again">同じ設定でもう一度</button>
      <button class="btn" data-act="to-setup">設定に戻る</button>`;

/** actions: 画面の下に並べるボタンのHTML(オンライン対戦では、ホストかどうかで変える) */
export function resultViewHtml(v: ResultView, actions: string = LOCAL_ACTIONS): string {
  const { board, final: g } = v;
  const svg = renderBoardSvg({ board, background: v.map.background(), pub: g, secretFugitivePos: g.players[0].pos, trail: g.fugitiveTrail, targets: new Set(), selected: null, labels: hasNames(board) && v.showNames ? layoutLabels(board) : undefined });
  const winner = g.winner === 'fugitive' ? '逃走者' : '追跡者';
  return `
  <main class="screen result">
    <h1>${winner}の勝ち!</h1>
    <p class="reason">${esc(g.winReason)}</p>
    <p>逃走者: <b>${dispName(g, 0)}</b> / 追跡者: ${g.players
      .slice(1)
      .map((_, i) => `<b>${dispName(g, i + 1)}</b>`)
      .join('、')}</p>
    <section class="panel"><h2>逃走者の通った道(点線)</h2><div class="board-wrap"><div class="board-inner" style="width:${v.zoom * 100}%">${svg}</div></div>
    <p class="route">経路: ${g.fugitiveTrail.map((x) => stationWithKana(board, x)).join(' → ')}</p></section>
    <section class="panel"><h2>行動ログ</h2><ul class="feed">${v.feed.slice().reverse().map((f) => `<li>${f}</li>`).join('')}</ul></section>
    <div class="row center">
      ${actions}
    </div>
  </main>`;
}
