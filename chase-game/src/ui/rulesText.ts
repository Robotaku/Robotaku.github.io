/**
 * 「ルール」ボタンで出す説明文。ゲームのルールを変えたら、ここと README も直すこと。
 * 数値(チケット枚数・位置公開の手数など)と、手段の呼び名・路線の説明は、遊んでいるマップから取る。
 */
import { MAX_SEATS, MIN_SEATS, rulesOf } from '../game/config';
import type { Board, RuleSet } from '../game/types';
import type { MapDef } from '../maps';
import { modeLabel, stationLabel } from './format';
import { currentMap, ui } from './state';

export function rulesHtml(board: Board, map: MapDef): string {
  const r = rulesOf(board);
  const L = (k: Parameters<typeof modeLabel>[1]): string => modeLabel(board, k);
  // 鉄道が3本以上集まる駅(乗換ハブ)の名前。ルール文の {hubs} に入れる
  const railCount = new Map<number, number>();
  for (const e of board.edges) if (e.mode === 'metro') for (const id of [e.a, e.b]) railCount.set(id, (railCount.get(id) ?? 0) + 1);
  const hubs = [...railCount].filter(([, n]) => n >= 3).map(([id]) => stationLabel(board, id)).join('・');
  const metroNote = map.ruleNotes.metro.replace('{hubs}', hubs);
  return `
<h3>勝ち負け</h3>
<ul>
  <li><b>追跡者の勝ち</b>: 追跡者のだれかが、逃走者と同じ駅に止まったら勝ちです。</li>
  <li><b>逃走者の勝ち</b>: 逃走者の移動記録(${r.maxRounds}手)を埋めて逃げ切るか、追跡者が全員動けなくなる(チケット切れ・行き場なし)と勝ちです。</li>
  <li>逃走者が動ける駅・チケットを失ったときは、追跡者の勝ちです。</li>
</ul>
<h3>手番</h3>
<ul>
  <li>1ラウンドごとに「逃走者 → 追跡者1 → 追跡者2 …」の順に1回ずつ移動します。</li>
  <li>移動先は、いま立っている駅から線でつながった隣の駅です。</li>
  <li>追跡者がいる駅には、逃走者も他の追跡者も入れません。</li>
  <li>動ける手がない追跡者は、自動でパスします。</li>
</ul>
<h3>移動手段とチケット</h3>
<ul>
  <li><span class="chip taxi">${L('taxi')}</span> 黄色い線。ほぼ全駅で使えます。</li>
  <li><span class="chip bus">${L('bus')}</span> ${map.ruleNotes.bus}</li>
  <li><span class="chip metro">${L('metro')}</span> ${metroNote}</li>
  <li>手段ごとにチケットの枚数が決まっていて、使うと1枚減ります。0枚の手段は使えません。</li>
  <li>追跡者(1人あたり): ${L('taxi')}${r.chaserTickets.taxi}・${L('bus')}${r.chaserTickets.bus}・${L('metro')}${r.chaserTickets.metro}</li>
  <li>逃走者: ${L('taxi')}${r.fugitiveTickets.taxi}・${L('bus')}${r.fugitiveTickets.bus}・${L('metro')}${r.fugitiveTickets.metro} から始まります。</li>
  ${r.transferTickets ? '<li><b>追跡者が使い終えたチケットは、逃走者に渡ります。</b>追跡者が動くほど、逃走者の手持ちが増えます。</li>' : ''}
</ul>
<h3>逃走者だけの特別なカード</h3>
<ul>
  <li><span class="chip black">${L('black')}チケット</span> どの路線にも使えて、<b>追跡者には手段が分かりません</b>(「黒」とだけ記録されます)。<b>船</b>(川を渡る黒い点線)は、このチケットでしか乗れません。枚数は追跡者の人数で決まります(${countsText(r.blackTickets)})。</li>
  <li><span class="chip dbl">2×カード</span> 1ラウンドに<b>続けて2回</b>動けます。それぞれ別のチケットを使い、記録は2手分つきます。枚数は追跡者の人数で決まります(${countsText(r.doubleCards)})。</li>
  <li>残りのブラック・2×の枚数は、逃走者本人にしか見えません。</li>
</ul>
<h3>見えるもの・見えないもの</h3>
<ul>
  <li>逃走者の位置は追跡者には見えません。見えるのは「使った移動手段」だけです。</li>
  <li><b>${revealText(r)}手目</b>だけ、移動後の位置が公開されます(紫のひし形)。2×カードの手も1手と数えます。</li>
  <li>逃走者は最初、★印の${board.fugitiveStarts.length}駅のどこかから始まります。${map.ruleNotes.starts ?? ''}</li>
  <li>追跡者の位置とチケット残りは全員に公開されています。</li>
</ul>
<h3>端末の受け渡し</h3>
<ul>
  <li>人間の手番が変わるたびに「端末を○○さんに渡してください」の画面が出ます。渡されたら、ボタンを押すまで盤面は見えません。</li>
</ul>`;
}

/** ルールのモーダル(show が true のときだけ表示) */
export function rulesModalHtml(show: boolean, board: Board, map: MapDef): string {
  if (!show) return '';
  return `<div class="modal"><div class="modal-body"><h2>ルール</h2>${rulesHtml(board, map)}<button class="btn primary" data-act="rules">閉じる</button></div></div>`;
}

/** ルールのモーダル(ui.showRules が true のときだけ表示) */
export function rulesModal(): string {
  return rulesModalHtml(ui.showRules, ui.board, currentMap());
}

/** 追跡者の人数ごとの枚数。同じ枚数が続く人数はまとめる(例: 「1〜2人: 1枚 / 3人: 3枚 / 4人以上: 4枚」) */
function countsText(f: (n: number) => number): string {
  const runs: { from: number; to: number; v: number }[] = [];
  for (let n = MIN_SEATS - 1; n <= MAX_SEATS - 1; n++) {
    const last = runs[runs.length - 1];
    if (last && last.v === f(n)) last.to = n;
    else runs.push({ from: n, to: n, v: f(n) });
  }
  return runs
    .map((r, i) => `追跡者${r.from === r.to ? `${r.from}人` : i === runs.length - 1 ? `${r.from}人以上` : `${r.from}〜${r.to}人`}: ${r.v}枚`)
    .join(' / ');
}

/** 位置が公開される手数。追跡者の人数で変わるマップでは、それぞれ書く */
function revealText(r: RuleSet): string {
  if (!r.revealRoundsFor) return r.revealRounds.join('・');
  const groups = new Map<string, number[]>();
  for (let n = MIN_SEATS - 1; n <= MAX_SEATS - 1; n++) {
    const k = r.revealRoundsFor(n).join('・');
    groups.set(k, [...(groups.get(k) ?? []), n]);
  }
  if (groups.size === 1) return [...groups.keys()][0];
  return [...groups].map(([k, ns]) => `追跡者${ns.length > 1 ? `${ns[0]}〜${ns[ns.length - 1]}` : ns[0]}人のとき ${k}`).join(' / ');
}
