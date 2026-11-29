/**
 * 実在マップの生成スクリプト。仕様(src/maps/*Spec.ts)から、盤面(src/maps/<id>.ts)を作る。
 *
 *   使い方:  npx vite-node scripts/buildMap.ts kyoto [--preview 出力先.html] [--no-write]
 *
 * やること:
 *   1. 緯度経度を盤面の座標(1000x700)に投影する。中心部を広げる(魚眼)ことで、密集した都心を読みやすくする
 *   2. 駅どうしが近すぎる所を、少しずつ押し広げる(最小間隔を確保)
 *   3. タクシー(徒歩・道路)の辺を、近い駅どうしから自動で作る(Gabrielグラフ。長すぎる辺は除く。次数2以上・連結を保証)
 *   4. 鉄道・バス・船の辺を、仕様の地名から作る
 *   5. 開始位置の候補を、バス・地下鉄・船が停まらない駅から選ぶ
 *   6. 合格基準(src/maps/metrics.ts)で検査し、結果を表示する
 *   7. src/maps/<id>.ts を書き出す(--no-write なら書かない)
 * 出力は決定的(同じ仕様なら同じ結果)。座標は概算で、正確な地図ではなく「デフォルメ」。
 */
import { writeFileSync } from 'node:fs';
import type { Board, Edge, Station } from '../src/game/types';
import { KYOTO_SPEC } from '../src/maps/kyotoSpec';
import type { MapSpec } from '../src/maps/kyotoSpec';
import { DEFAULT_PROFILE, analyzeBoard, checkProfile, edgeDistance } from '../src/maps/metrics';

const PROFILE = { ...DEFAULT_PROFILE, ...(KYOTO_SPEC.profile ?? {}) };

const SPECS: Record<string, MapSpec> = { kyoto: KYOTO_SPEC };

// ---- 調整つまみ
const W = 1000;
const H = 700;
const MARGIN_X = 70;
const MARGIN_Y = 55;
const FISHEYE = 0.72; // 小さいほど中心部を大きく広げる(1なら広げない)
const MIN_SPACING = 72; // 駅どうしの最小間隔(合格基準は58px以上)
const TAXI_CAP = 2.6; // タクシー辺の最大の長さ = 「いちばん近い駅までの距離の中央値」のこの倍
const TAXI_DEGREE_TARGET = 3.1; // タクシーの次数の平均の目標(疎な網。最初のマップは3.2)

const id = process.argv[2] ?? 'kyoto';
const spec = SPECS[id];
if (!spec) throw new Error(`未知のマップ: ${id}`);
const previewIdx = process.argv.indexOf('--preview');
const previewPath = previewIdx >= 0 ? process.argv[previewIdx + 1] : null;
const noWrite = process.argv.includes('--no-write');

// ------------------------------------------------------------ 1. 投影
const lat0 = spec.stations.reduce((a, s) => a + s.lat, 0) / spec.stations.length;
const lon0 = spec.stations.reduce((a, s) => a + s.lon, 0) / spec.stations.length;
const kmX = (lon: number): number => (lon - lon0) * 111.32 * Math.cos((lat0 * Math.PI) / 180);
const kmY = (lat: number): number => (lat0 - lat) * 110.57;
const center = spec.stations.find((s) => s.name === '烏丸御池') ?? spec.stations[0];
const cx = kmX(center.lon);
const cy = kmY(center.lat);
const radius = (s: { lat: number; lon: number }): number => Math.hypot(kmX(s.lon) - cx, kmY(s.lat) - cy);
const rMax = Math.max(...spec.stations.map(radius));
function fisheye(lat: number, lon: number): { x: number; y: number } {
  const vx = kmX(lon) - cx;
  const vy = kmY(lat) - cy;
  const r = Math.hypot(vx, vy);
  if (r < 1e-9) return { x: 0, y: 0 };
  const r2 = rMax * Math.pow(r / rMax, FISHEYE);
  return { x: (vx * r2) / r, y: (vy * r2) / r };
}
const fished = spec.stations.map((s) => fisheye(s.lat, s.lon));
const minX = Math.min(...fished.map((p) => p.x));
const maxX = Math.max(...fished.map((p) => p.x));
const minY = Math.min(...fished.map((p) => p.y));
const maxY = Math.max(...fished.map((p) => p.y));
/** 緯度経度 → 盤面座標(駅も背景も同じ変換を使う) */
function project(lat: number, lon: number): { x: number; y: number } {
  const p = fisheye(lat, lon);
  return {
    x: MARGIN_X + ((p.x - minX) / (maxX - minX)) * (W - 2 * MARGIN_X),
    y: MARGIN_Y + ((p.y - minY) / (maxY - minY)) * (H - 2 * MARGIN_Y),
  };
}
const base = spec.stations.map((s) => project(s.lat, s.lon));

// ------------------------------------------------------------ 2. 駅どうしの最小間隔を確保し、長い線が途中の駅の真上を通らないよう駅を押しのける
const nameIndex = new Map(spec.stations.map((s, i) => [s.name, i]));
const idx = (n: string): number => {
  const v = nameIndex.get(n);
  if (v === undefined) throw new Error(`仕様に未定義の地名: ${n}`);
  return v;
};
const linePairs: [number, number][] = [...spec.rail, ...spec.bus, ...spec.ferry].flatMap((l) => l.hops.map(([a, b]) => [idx(a), idx(b)] as [number, number]));
const CLEAR_TARGET = 34; // 線と、途中の駅との間隔の目標(合格基準は28px以上)
const pos = base.map((p) => ({ ...p }));
for (let iter = 0; iter < 1200; iter++) {
  for (let i = 0; i < pos.length; i++) {
    for (let j = i + 1; j < pos.length; j++) {
      const dx = pos[j].x - pos[i].x;
      const dy = pos[j].y - pos[i].y;
      const d = Math.hypot(dx, dy) || 0.01;
      if (d < MIN_SPACING) {
        const push = (MIN_SPACING - d) / 2;
        pos[i].x -= (dx / d) * push;
        pos[i].y -= (dy / d) * push;
        pos[j].x += (dx / d) * push;
        pos[j].y += (dy / d) * push;
      }
    }
  }
  // 線(端点以外の駅から離す)
  for (const [a, b] of linePairs) {
    const ax = pos[a].x, ay = pos[a].y, bx = pos[b].x, by = pos[b].y;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy || 1;
    for (let k = 0; k < pos.length; k++) {
      if (k === a || k === b) continue;
      const t = ((pos[k].x - ax) * dx + (pos[k].y - ay) * dy) / len2;
      if (t <= 0.02 || t >= 0.98) continue; // 端点の近くは、駅どうしの間隔の処理に任せる
      const fx = ax + t * dx, fy = ay + t * dy;
      const d = Math.hypot(pos[k].x - fx, pos[k].y - fy) || 0.01;
      if (d < CLEAR_TARGET) {
        const push = (CLEAR_TARGET - d) * 0.5;
        // 線のどちら側にいるかで、離れる向きを決める(ちょうど線上なら、法線の一方向)
        const nx = d > 0.5 ? (pos[k].x - fx) / d : -dy / Math.sqrt(len2);
        const ny = d > 0.5 ? (pos[k].y - fy) / d : dx / Math.sqrt(len2);
        pos[k].x += nx * push;
        pos[k].y += ny * push;
      }
    }
  }
  for (let i = 0; i < pos.length; i++) {
    pos[i].x += (base[i].x - pos[i].x) * 0.004; // 元の位置へ少し戻す(戻す力は弱く)
    pos[i].y += (base[i].y - pos[i].y) * 0.004;
    pos[i].x = Math.min(W - 40, Math.max(40, pos[i].x));
    pos[i].y = Math.min(H - 40, Math.max(40, pos[i].y));
  }
}
const stations: Station[] = spec.stations.map((s, i) => ({ id: i + 1, x: Math.round(pos[i].x), y: Math.round(pos[i].y), name: s.name, kana: s.kana }));
const idOf = new Map(stations.map((s) => [s.name!, s.id]));
const nameToId = (n: string): number => {
  const v = idOf.get(n);
  if (v === undefined) throw new Error(`仕様に未定義の地名: ${n}`);
  return v;
};
const dist = (a: number, b: number): number => Math.hypot(stations[a - 1].x - stations[b - 1].x, stations[a - 1].y - stations[b - 1].y);

// ------------------------------------------------------------ 3. タクシーの辺(まず疎な網を作り、平均次数が目標になるまで足す)
const N = stations.length;
const nearest = stations.map((s) => Math.min(...stations.filter((t) => t.id !== s.id).map((t) => dist(s.id, t.id))));
const median = [...nearest].sort((a, b) => a - b)[Math.floor(N / 2)];
const cap = TAXI_CAP * median;
const key = (a: number, b: number): string => `${Math.min(a, b)}-${Math.max(a, b)}`;
const taxi = new Map<string, [number, number]>();
// 相対近傍グラフ: aとbの間に、「aにもbにも、abより近い駅」がなければ辺にする(Gabrielより疎な、自然な道路網に近い)
for (let a = 1; a <= N; a++) {
  for (let b = a + 1; b <= N; b++) {
    const d = dist(a, b);
    if (d > cap) continue;
    let blocked = false;
    for (let c = 1; c <= N && !blocked; c++) {
      if (c !== a && c !== b && Math.max(dist(a, c), dist(b, c)) < d - 1e-6) blocked = true;
    }
    if (!blocked) taxi.set(key(a, b), [a, b]);
  }
}
// 平均次数が目標に届くまで、Gabrielの辺(円の中に他の駅がない辺)を短い順に足す
{
  const gab: { d: number; a: number; b: number }[] = [];
  for (let a = 1; a <= N; a++) {
    for (let b = a + 1; b <= N; b++) {
      const d = dist(a, b);
      if (d > cap || taxi.has(key(a, b))) continue;
      const mx = (stations[a - 1].x + stations[b - 1].x) / 2;
      const my = (stations[a - 1].y + stations[b - 1].y) / 2;
      let blocked = false;
      for (let c = 1; c <= N && !blocked; c++) {
        if (c !== a && c !== b && Math.hypot(stations[c - 1].x - mx, stations[c - 1].y - my) < d / 2 - 1e-6) blocked = true;
      }
      if (!blocked) gab.push({ d, a, b });
    }
  }
  gab.sort((p, q) => p.d - q.d);
  for (const g of gab) {
    if ((2 * taxi.size) / N >= TAXI_DEGREE_TARGET) break;
    taxi.set(key(g.a, g.b), [g.a, g.b]);
  }
}
const deg = (): number[] => {
  const d = new Array<number>(N + 1).fill(0);
  for (const [a, b] of taxi.values()) (d[a]++, d[b]++);
  return d;
};
// 次数が2未満の駅は、近い駅へつなぐ(長くても)
for (let guard = 0; guard < 200; guard++) {
  const d = deg();
  const low = [...Array(N).keys()].map((i) => i + 1).filter((v) => d[v] < 2);
  if (!low.length) break;
  for (const v of low) {
    const cand = [...Array(N).keys()].map((i) => i + 1).filter((u) => u !== v && !taxi.has(key(u, v))).sort((p, q) => dist(v, p) - dist(v, q));
    if (cand.length) taxi.set(key(v, cand[0]), [v, cand[0]]);
  }
}
// 連結にする(離れた島は、最も近い組でつなぐ)
function components(): number[][] {
  const adj = new Map<number, number[]>();
  for (let i = 1; i <= N; i++) adj.set(i, []);
  for (const [a, b] of taxi.values()) (adj.get(a)!.push(b), adj.get(b)!.push(a));
  const seen = new Set<number>();
  const comps: number[][] = [];
  for (let i = 1; i <= N; i++) {
    if (seen.has(i)) continue;
    const comp: number[] = [];
    const q = [i];
    seen.add(i);
    while (q.length) {
      const u = q.pop()!;
      comp.push(u);
      for (const v of adj.get(u)!) if (!seen.has(v)) (seen.add(v), q.push(v));
    }
    comps.push(comp);
  }
  return comps;
}
for (let guard = 0; guard < 50; guard++) {
  const comps = components();
  if (comps.length === 1) break;
  let best: [number, number] | null = null;
  let bestD = Infinity;
  for (const a of comps[0]) for (const c of comps.slice(1)) for (const b of c) if (dist(a, b) < bestD) ((bestD = dist(a, b)), (best = [a, b]));
  taxi.set(key(best![0], best![1]), best!);
}
// 仕様による除去・追加
for (const [a, b] of spec.taxiRemove ?? []) taxi.delete(key(nameToId(a), nameToId(b)));
for (const [a, b] of spec.taxiAdd ?? []) taxi.set(key(nameToId(a), nameToId(b)), [nameToId(a), nameToId(b)]);

// ------------------------------------------------------------ 4. 鉄道・バス・船の辺
const edges: Edge[] = [];
const comments = new Map<number, string>(); // 辺の並びの先頭に付けるコメント
const sortedTaxi = [...taxi.values()].map(([a, b]) => [Math.min(a, b), Math.max(a, b)] as [number, number]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
comments.set(edges.length, 'タクシー(徒歩・道路): 近い地点どうし。駅の位置から自動で作る(scripts/buildMap.ts)');
for (const [a, b] of sortedTaxi) edges.push({ a, b, mode: 'taxi' });
const seenNonTaxi = new Set<string>();
const addLinks = (links: MapSpec['rail'], mode: 'metro' | 'bus' | 'ferry', label: string): void => {
  for (const link of links) {
    comments.set(edges.length, `${label}: ${link.line}`);
    for (const [na, nb] of link.hops) {
      const a = nameToId(na);
      const b = nameToId(nb);
      const k = `${mode}:${key(a, b)}`;
      if (seenNonTaxi.has(k)) continue;
      seenNonTaxi.add(k);
      edges.push({ a: Math.min(a, b), b: Math.max(a, b), mode });
    }
  }
};
addLinks(spec.rail, 'metro', '鉄道');
addLinks(spec.bus, 'bus', 'バス');
addLinks(spec.ferry, 'ferry', '船');

// 乗り物(鉄道・バス・船)で結んだ2地点は、徒歩の近隣ではない。タクシーの辺があれば外す(網が切れたり次数が2未満になる場合は残す)
{
  const connected = (): boolean => components().length === 1;
  for (const e of edges.filter((x) => x.mode !== 'taxi')) {
    const k = key(e.a, e.b);
    const had = taxi.get(k);
    if (!had) continue;
    taxi.delete(k);
    const d = deg();
    if (!connected() || d[e.a] < 2 || d[e.b] < 2) taxi.set(k, had);
  }
  // edges からタクシー辺を作り直す
  for (let i = edges.length - 1; i >= 0; i--) if (edges[i].mode === 'taxi') edges.splice(i, 1);
  const rebuilt = [...taxi.values()].map(([a, b]) => ({ a: Math.min(a, b), b: Math.max(a, b), mode: 'taxi' as const })).sort((p, q) => p.a - q.a || p.b - q.b);
  edges.unshift(...rebuilt);
  // コメントの位置(辺の並びの番号)がずれるので付け直す
  const shift = rebuilt.length - sortedTaxi.length;
  const moved = new Map<number, string>();
  for (const [i, c] of comments) moved.set(i === 0 ? 0 : i + shift, c);
  comments.clear();
  for (const [i, c] of moved) comments.set(i, c);
}

// 長い線が途中の駅の真上を通らないよう、必要な辺だけ曲線にする(膨らみは、できるだけ小さく)
{
  const clearance = (e: Edge, bulge: number): number => {
    let min = Infinity;
    for (const s of stations) {
      if (s.id === e.a || s.id === e.b) continue;
      min = Math.min(min, edgeDistance(s.x, s.y, stations[e.a - 1].x, stations[e.a - 1].y, stations[e.b - 1].x, stations[e.b - 1].y, bulge));
    }
    return min;
  };
  const target = PROFILE.minClearance + 4; // 基準より少し余裕を持たせる
  for (const e of edges) {
    if (e.mode === 'taxi') continue;
    if (clearance(e, 0) >= target) continue;
    let best = 0;
    let bestC = clearance(e, 0);
    for (const mag of [50, 80, 110, 140, 170, 200]) {
      for (const sign of [1, -1]) {
        const c = clearance(e, sign * mag);
        if (c >= target) {
          best = sign * mag;
          bestC = c;
          break;
        }
        if (c > bestC) ((bestC = c), (best = sign * mag));
      }
      if (bestC >= target) break;
    }
    if (best) e.bulge = best;
  }
}

// ------------------------------------------------------------ 5. 開始位置の候補
const stops = new Set<number>();
for (const e of edges) if (e.mode !== 'taxi') (stops.add(e.a), stops.add(e.b));
const free = stations.filter((s) => !stops.has(s.id)).map((s) => s.id);
function farthestFirst(cands: number[], count: number, seed: number[]): number[] {
  const chosen = [...seed];
  const out: number[] = [];
  const pool = [...cands];
  while (out.length < count && pool.length) {
    let best = -1;
    let bestD = -1;
    for (const c of pool) {
      const d = chosen.length ? Math.min(...chosen.map((x) => dist(c, x))) : 0;
      if (d > bestD) ((bestD = d), (best = c));
    }
    out.push(best);
    chosen.push(best);
    pool.splice(pool.indexOf(best), 1);
  }
  return out;
}
const fugitiveStarts = farthestFirst(free, Math.min(5, free.length), []).sort((a, b) => a - b);
const near = new Set<number>(fugitiveStarts);
for (const e of edges) {
  if (e.mode === 'ferry') continue;
  if (fugitiveStarts.includes(e.a)) near.add(e.b);
  if (fugitiveStarts.includes(e.b)) near.add(e.a);
}
const chaserPool = free.filter((v) => !near.has(v));
const chaserStarts = farthestFirst(chaserPool, 15, fugitiveStarts).sort((a, b) => a - b);

// ------------------------------------------------------------ 6. 検査
const board: Board = {
  id: spec.id,
  title: spec.title,
  stations,
  edges,
  fugitiveStarts,
  chaserStarts,
  modeLabels: { metro: '鉄道' },
};
const m = analyzeBoard(board);
console.log(`【${spec.title}】駅${m.stationCount} / 辺 ${JSON.stringify(m.edgeCount)}`);
console.log(`  タクシー次数 最小${m.taxiDegreeMin} 平均${m.taxiDegreeMean.toFixed(2)} / タクシー専用の駅 ${(m.taxiOnlyShare * 100).toFixed(0)}%`);
console.log(`  直径 全手段${m.diameterAll}・タクシー${m.diameterTaxi} / 平均最短手数(全手段)${m.meanPathAll.toFixed(2)}`);
console.log(`  関節点(全手段)${m.articulationAll} / 橋 全手段${m.bridgesAll}・タクシー${m.bridgesTaxi}`);
const hopSummary = (h: number[]): string => (h.length ? `${Math.min(...h)}〜${Math.max(...h)}(中央${[...h].sort((a, b) => a - b)[Math.floor(h.length / 2)]})` : 'なし');
console.log(`  辺の長さ(タクシー距離) バス${hopSummary(m.hopLengths.bus)} 鉄道${hopSummary(m.hopLengths.metro)} 船${hopSummary(m.hopLengths.ferry)}`);
{
  const taxiAdjX = new Map<number, Set<number>>();
  for (const st of stations) taxiAdjX.set(st.id, new Set());
  for (const e of edges) if (e.mode === 'taxi') (taxiAdjX.get(e.a)!.add(e.b), taxiAdjX.get(e.b)!.add(e.a));
  const hop = (a: number, b: number): number => {
    const d = new Map<number, number>([[a, 0]]);
    const q = [a];
    for (let h = 0; h < q.length; h++) for (const v of taxiAdjX.get(q[h])!) if (!d.has(v)) (d.set(v, d.get(q[h])! + 1), q.push(v));
    return d.get(b) ?? Infinity;
  };
  const rows = edges.filter((e) => e.mode === 'metro').map((e) => `${stations[e.a - 1].name}–${stations[e.b - 1].name}:${hop(e.a, e.b)}`);
  console.log('  鉄道の辺(タクシー距離): ' + rows.join(' / '));
}
console.log(`  鉄道ハブ(3本以上)${m.metroHubs} / 最小間隔${m.minSpacing.toFixed(0)}px / 線と駅の最小間隔${m.minClearance.toFixed(0)}px`);
console.log(`  開始候補: 逃走者${fugitiveStarts.length}(${fugitiveStarts.join(',')}) 追跡者${chaserStarts.length}`);
const problems = checkProfile(m, PROFILE);
{
  const adjT = new Map<number, Set<number>>();
  for (const st of stations) adjT.set(st.id, new Set());
  for (const e of edges) if (e.mode === 'taxi') (adjT.get(e.a)!.add(e.b), adjT.get(e.b)!.add(e.a));
  const bridges: string[] = [];
  for (const e of edges.filter((x) => x.mode === 'taxi')) {
    adjT.get(e.a)!.delete(e.b);
    adjT.get(e.b)!.delete(e.a);
    const seen = new Set<number>([e.a]);
    const q = [e.a];
    while (q.length) for (const v of adjT.get(q.pop()!)!) if (!seen.has(v)) (seen.add(v), q.push(v));
    if (!seen.has(e.b)) bridges.push(`${stations[e.a - 1].name}–${stations[e.b - 1].name}`);
    adjT.get(e.a)!.add(e.b);
    adjT.get(e.b)!.add(e.a);
  }
  if (bridges.length) console.log('  タクシーだけの網の橋: ' + bridges.join('、'));
}
console.log(problems.length ? '  ✗ 合格基準を破っている点:\n' + problems.map((p) => '    - ' + p).join('\n') : '  ✓ 合格基準をすべて満たしています');
// 基準を破っている辺を具体的に示す
const nameOf = (v: number): string => stations[v - 1].name!;
{
  const bad: string[] = [];
  const taxiAdj = new Map<number, Set<number>>();
  for (const s of stations) taxiAdj.set(s.id, new Set());
  for (const e of edges) if (e.mode === 'taxi') (taxiAdj.get(e.a)!.add(e.b), taxiAdj.get(e.b)!.add(e.a));
  const hopOf = (a: number, b: number): number => {
    const d = new Map<number, number>([[a, 0]]);
    const q = [a];
    for (let h = 0; h < q.length; h++) for (const v of taxiAdj.get(q[h])!) if (!d.has(v)) (d.set(v, d.get(q[h])! + 1), q.push(v));
    return d.get(b) ?? Infinity;
  };
  for (const e of edges) {
    if (e.mode === 'taxi') continue;
    const h = hopOf(e.a, e.b);
    const lo = e.mode === 'bus' ? PROFILE.busHop[0] : e.mode === 'metro' ? PROFILE.metroHopMin : PROFILE.ferryHopMin;
    const hi = e.mode === 'bus' ? PROFILE.busHop[1] : Infinity;
    if (h < lo || h > hi) bad.push(`${e.mode === 'metro' ? '鉄道' : e.mode === 'bus' ? 'バス' : '船'} ${nameOf(e.a)}–${nameOf(e.b)}: タクシー距離${h}`);
  }
  if (bad.length) console.log('  基準外の辺:\n' + bad.map((b) => '    ' + b).join('\n'));
}

{
  // 線が他の駅に近すぎる辺(28px未満)
  const segDist = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  };
  const near: string[] = [];
  for (const e of edges) {
    if (e.mode === 'taxi') continue;
    for (const s of stations) {
      if (s.id === e.a || s.id === e.b) continue;
      const dd = edgeDistance(s.x, s.y, stations[e.a - 1].x, stations[e.a - 1].y, stations[e.b - 1].x, stations[e.b - 1].y, e.bulge);
      if (dd < PROFILE.minClearance) near.push(`${e.mode === 'metro' ? '鉄道' : e.mode === 'bus' ? 'バス' : '船'} ${nameOf(e.a)}–${nameOf(e.b)} が ${s.name} に ${dd.toFixed(0)}px`);
    }
  }
  if (near.length) console.log('  線が駅に近すぎる:\n' + near.map((n) => '    ' + n).join('\n'));
  // 関節点(全手段・船を除く)
  const adjAll = new Map<number, Set<number>>();
  for (const s of stations) adjAll.set(s.id, new Set());
  for (const e of edges) if (e.mode !== 'ferry') (adjAll.get(e.a)!.add(e.b), adjAll.get(e.b)!.add(e.a));
  const cuts: string[] = [];
  for (const s of stations) {
    const seen = new Set<number>([s.id]);
    const start = stations.find((t) => t.id !== s.id)!.id;
    const q = [start];
    seen.add(start);
    while (q.length) for (const v of adjAll.get(q.pop()!)!) if (!seen.has(v)) (seen.add(v), q.push(v));
    if (seen.size < N) cuts.push(`${s.name}(切ると${N - seen.size}駅が分断)`);
  }
  if (cuts.length) console.log('  関節点: ' + cuts.join('、'));
}

// ------------------------------------------------------------ 7. 背景(緯度経度→盤面座標)
const pt = (lat: number, lon: number): string => {
  const p = project(lat, lon);
  return `${p.x.toFixed(0)},${p.y.toFixed(0)}`;
};
function backgroundSvg(): string {
  const parts: string[] = [];
  parts.push(`<g class="bg" pointer-events="none">`);
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" rx="14" fill="#f3efe4"/>`);
  /** 多角形の角を削って滑らかにする(Chaikin法)。山並みを自然な形に見せる */
  const smooth = (pts: { x: number; y: number }[], rounds: number): { x: number; y: number }[] => {
    let cur = pts;
    for (let r = 0; r < rounds; r++) {
      const next: { x: number; y: number }[] = [];
      for (let i = 0; i < cur.length; i++) {
        const a = cur[i];
        const b = cur[(i + 1) % cur.length];
        next.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y }, { x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y });
      }
      cur = next;
    }
    return cur;
  };
  for (const a of spec.areas) {
    const fill = a.kind === 'mountain' ? '#d8e2c6' : '#c5e2b6';
    const poly = smooth(a.points.map(([la, lo]) => project(la, lo)), a.kind === 'mountain' ? 3 : 1);
    parts.push(`<polygon points="${poly.map((p) => `${p.x.toFixed(0)},${p.y.toFixed(0)}`).join(' ')}" fill="${fill}" fill-opacity="${a.kind === 'mountain' ? 0.75 : 0.9}" stroke="${a.kind === 'mountain' ? '#bccaa6' : '#a8cf98'}" stroke-width="1.5" stroke-linejoin="round"/>`);
  }
  for (const r of spec.rivers) {
    const d = r.points.map(([la, lo], i) => `${i ? 'L' : 'M'}${pt(la, lo)}`).join(' ');
    parts.push(`<path d="${d}" fill="none" stroke="#a9d3ec" stroke-width="${r.width + 8}" stroke-linecap="round" stroke-linejoin="round"/>`);
    parts.push(`<path d="${d}" fill="none" stroke="#c9e6f6" stroke-width="${r.width}" stroke-linecap="round" stroke-linejoin="round"/>`);
  }
  parts.push(`<g text-anchor="middle" fill="#5d6f7d" fill-opacity="0.8" font-weight="700">`);
  for (const l of spec.labels) {
    const p = project(l.lat, l.lon);
    parts.push(`<text x="${p.x.toFixed(0)}" y="${p.y.toFixed(0)}" font-size="${l.size ?? 14}">${l.text}</text>`);
  }
  parts.push(`</g></g>`);
  return parts.join('');
}
const background = backgroundSvg();

// ------------------------------------------------------------ 出力
function emit(): string {
  const lines: string[] = [];
  lines.push(`/**`);
  lines.push(` * ${spec.title}マップの盤面データ。【自動生成】手で編集しないこと。`);
  lines.push(` * 元データ: src/maps/${spec.id}Spec.ts / 生成: npx vite-node scripts/buildMap.ts ${spec.id}`);
  lines.push(` * 座標は緯度経度からの概算で、中心部を広げ、近すぎる駅を押し広げた「デフォルメ」(正確な地図ではない)。`);
  lines.push(` */`);
  lines.push(`import type { Board, Edge, Station } from '../game/types';`);
  lines.push(``);
  lines.push(`const stations: Station[] = [`);
  for (const s of stations) lines.push(`  { id: ${s.id}, x: ${s.x}, y: ${s.y}, name: '${s.name}', kana: '${s.kana}' },`);
  lines.push(`];`);
  lines.push(``);
  lines.push(`const edges: Edge[] = [`);
  edges.forEach((e, i) => {
    if (comments.has(i)) lines.push(`  // ${comments.get(i)}`);
    lines.push(`  { a: ${e.a}, b: ${e.b}, mode: '${e.mode}'${e.bulge ? `, bulge: ${e.bulge}` : ''} },`);
  });
  lines.push(`];`);
  lines.push(``);
  lines.push(`export const KYOTO_BOARD: Board = {`);
  lines.push(`  id: '${spec.id}',`);
  lines.push(`  title: '${spec.title}',`);
  lines.push(`  stations,`);
  lines.push(`  edges,`);
  lines.push(`  fugitiveStarts: [${fugitiveStarts.join(', ')}],`);
  lines.push(`  chaserStarts: [${chaserStarts.join(', ')}],`);
  lines.push(`  modeLabels: { metro: '鉄道' },`);
  lines.push(`};`);
  lines.push(``);
  lines.push(`/** 背景の簡易地図(川・山並み・御所)。緯度経度から同じ投影で作った */`);
  lines.push(`export const KYOTO_BACKGROUND = ${JSON.stringify(background)};`);
  lines.push(``);
  return lines.join('\n');
}
if (!noWrite) {
  writeFileSync(`src/maps/${spec.id}Data.ts`, emit());
  console.log(`  → src/maps/${spec.id}Data.ts を書き出しました`);
}

// ------------------------------------------------------------ プレビュー(確認用のHTML)
if (previewPath) {
  const modeColor = { taxi: '#d9961a', bus: '#2e9e4f', metro: '#d32f2f', ferry: '#263238' } as const;
  const svg: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`, background];
  for (const mode of ['taxi', 'bus', 'metro', 'ferry'] as const) {
    for (const e of edges.filter((x) => x.mode === mode)) {
      const a = stations[e.a - 1];
      const b = stations[e.b - 1];
      const dash = mode === 'ferry' ? ' stroke-dasharray="2 8"' : '';
      const w = mode === 'taxi' ? 2.5 : mode === 'bus' ? 3.5 : 4.5;
      if (e.bulge) {
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
        const qx = (a.x + b.x) / 2 + (-dy / len) * e.bulge, qy = (a.y + b.y) / 2 + (dx / len) * e.bulge;
        svg.push(`<path d="M${a.x} ${a.y} Q${qx} ${qy} ${b.x} ${b.y}" fill="none" stroke="${modeColor[mode]}" stroke-width="${w}" stroke-linecap="round"${dash}/>`);
      } else {
        svg.push(`<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${modeColor[mode]}" stroke-width="${w}" stroke-opacity="${mode === 'taxi' ? 0.7 : 1}" stroke-linecap="round"${dash}/>`);
      }
    }
  }
  for (const s of stations) {
    svg.push(`<circle cx="${s.x}" cy="${s.y}" r="15" fill="#fff" stroke="#263238" stroke-width="2"/><text x="${s.x}" y="${s.y + 5}" text-anchor="middle" font-size="13" font-weight="700">${s.id}</text>`);
    svg.push(`<text x="${s.x + 19}" y="${s.y + 4}" font-size="13" font-weight="700" fill="#212121" stroke="#fff" stroke-width="3" paint-order="stroke">${s.name}</text>`);
  }
  svg.push('</svg>');
  writeFileSync(previewPath, `<html><body style="margin:0;font-family:sans-serif">${svg.join('')}</body></html>`);
  console.log(`  → プレビュー: ${previewPath}`);
}
