/**
 * マップの「遊べるデフォルメ」の合格基準。
 *
 * 実在の地形をそのまま写すと、川や山で行き止まり・難所ができて、ゲームが壊れやすい。
 * そこで、最初に作ったマップ(オリジナル)の実測から決めた「帯」を満たすことを、
 * バランス調整に入る前の条件にする。テスト(tests/maps.test.ts)と、マップ作成の検証スクリプトの両方が使う。
 * 画面(DOM)には触れない、純粋な関数だけ。
 */
import type { Board, EdgeMode } from '../game/types';

export interface BoardMetrics {
  stationCount: number;
  edgeCount: Record<EdgeMode, number>;
  /** タクシー網での次数の最小・平均 */
  taxiDegreeMin: number;
  taxiDegreeMean: number;
  /** バス・地下鉄・船のどれも停まらない(タクシーだけの)駅の割合 */
  taxiOnlyShare: number;
  /** 船を除く全手段の網での、最短手数の最大(直径)と平均 */
  diameterAll: number;
  meanPathAll: number;
  /** タクシーだけの網での直径 */
  diameterTaxi: number;
  /** 切ると網が分断される駅(関節点)の数と、辺(橋)の数。全手段の網と、タクシーだけの網 */
  articulationAll: number;
  bridgesAll: number;
  bridgesTaxi: number;
  /** 非タクシー辺の両端の、タクシーだけでの距離(手数)。タクシーでつながっていなければ Infinity */
  hopLengths: { bus: number[]; metro: number[]; ferry: number[] };
  /** 地下鉄が3本以上集まる駅(乗換ハブ)の数 */
  metroHubs: number;
  /** 駅どうしの最小間隔(盤面上のpx) */
  minSpacing: number;
  /** 線(端点以外の駅)との最小間隔(盤面上のpx)。短いタクシー辺は除く */
  minClearance: number;
}

type Adj = Map<number, Set<number>>;

function buildAdj(board: Board, modes: ReadonlySet<EdgeMode>): Adj {
  const adj: Adj = new Map(board.stations.map((s) => [s.id, new Set<number>()]));
  for (const e of board.edges) {
    if (!modes.has(e.mode)) continue;
    adj.get(e.a)!.add(e.b);
    adj.get(e.b)!.add(e.a);
  }
  return adj;
}

function bfs(adj: Adj, from: number): Map<number, number> {
  const d = new Map<number, number>([[from, 0]]);
  const q = [from];
  for (let h = 0; h < q.length; h++) {
    const u = q[h];
    for (const v of adj.get(u) ?? []) {
      if (!d.has(v)) {
        d.set(v, d.get(u)! + 1);
        q.push(v);
      }
    }
  }
  return d;
}

/** 関節点の数と橋の数(深さ優先探索) */
export function cutPointsAndBridges(adj: Adj): { articulation: number; bridges: number } {
  const idx = new Map<number, number>();
  const low = new Map<number, number>();
  const art = new Set<number>();
  let bridges = 0;
  let t = 0;
  const dfs = (u: number, parent: number | null): void => {
    idx.set(u, ++t);
    low.set(u, idx.get(u)!);
    let children = 0;
    for (const v of adj.get(u) ?? []) {
      if (v === parent) continue;
      if (idx.has(v)) low.set(u, Math.min(low.get(u)!, idx.get(v)!));
      else {
        children++;
        dfs(v, u);
        low.set(u, Math.min(low.get(u)!, low.get(v)!));
        if (low.get(v)! > idx.get(u)!) bridges++;
        if (parent !== null && low.get(v)! >= idx.get(u)!) art.add(u);
      }
    }
    if (parent === null && children > 1) art.add(u);
  };
  for (const id of adj.keys()) if (!idx.has(id)) dfs(id, null);
  return { articulation: art.size, bridges };
}

/** 辺(直線、または bulge のある曲線)と、点との最短距離 */
export function edgeDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number, bulge = 0): number {
  if (!bulge) return segmentDistance(px, py, ax, ay, bx, by);
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  const cx = (ax + bx) / 2 + (-dy / len) * bulge;
  const cy = (ay + by) / 2 + (dx / len) * bulge;
  let best = Infinity;
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;
    const x = (1 - t) * (1 - t) * ax + 2 * t * (1 - t) * cx + t * t * bx;
    const y = (1 - t) * (1 - t) * ay + 2 * t * (1 - t) * cy + t * t * by;
    best = Math.min(best, Math.hypot(px - x, py - y));
  }
  return best;
}

function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function analyzeBoard(board: Board): BoardMetrics {
  const stations = board.stations;
  const at = new Map(stations.map((s) => [s.id, s]));
  const taxi = buildAdj(board, new Set<EdgeMode>(['taxi']));
  const all = buildAdj(board, new Set<EdgeMode>(['taxi', 'bus', 'metro']));

  const edgeCount: Record<EdgeMode, number> = { taxi: 0, bus: 0, metro: 0, ferry: 0 };
  for (const e of board.edges) edgeCount[e.mode]++;

  const degrees = stations.map((s) => taxi.get(s.id)!.size);
  const stops = new Set<number>();
  for (const e of board.edges) if (e.mode !== 'taxi') (stops.add(e.a), stops.add(e.b));

  let diameterAll = 0, diameterTaxi = 0, sum = 0, count = 0;
  const taxiDist = new Map<number, Map<number, number>>();
  for (const s of stations) {
    const dAll = bfs(all, s.id);
    const dTaxi = bfs(taxi, s.id);
    taxiDist.set(s.id, dTaxi);
    for (const [id, v] of dAll) if (id !== s.id) (diameterAll = Math.max(diameterAll, v), (sum += v), count++);
    for (const [id, v] of dTaxi) if (id !== s.id) diameterTaxi = Math.max(diameterTaxi, v);
  }

  const hop = (mode: 'bus' | 'metro' | 'ferry'): number[] =>
    board.edges.filter((e) => e.mode === mode).map((e) => taxiDist.get(e.a)!.get(e.b) ?? Infinity);

  const metroDeg = new Map<number, number>();
  for (const e of board.edges) if (e.mode === 'metro') for (const id of [e.a, e.b]) metroDeg.set(id, (metroDeg.get(id) ?? 0) + 1);

  let minSpacing = Infinity;
  for (let i = 0; i < stations.length; i++) {
    for (let j = i + 1; j < stations.length; j++) {
      minSpacing = Math.min(minSpacing, Math.hypot(stations[i].x - stations[j].x, stations[i].y - stations[j].y));
    }
  }
  // 線と、端点以外の駅との間隔。タクシー辺は短く隣どうしをつなぐだけなので、バス・地下鉄・船だけを見る
  let minClearance = Infinity;
  for (const e of board.edges) {
    if (e.mode === 'taxi') continue;
    const a = at.get(e.a)!;
    const b = at.get(e.b)!;
    for (const s of stations) {
      if (s.id === e.a || s.id === e.b) continue;
      minClearance = Math.min(minClearance, edgeDistance(s.x, s.y, a.x, a.y, b.x, b.y, e.bulge));
    }
  }

  const cpAll = cutPointsAndBridges(all);
  const cpTaxi = cutPointsAndBridges(taxi);
  return {
    stationCount: stations.length,
    edgeCount,
    taxiDegreeMin: Math.min(...degrees),
    taxiDegreeMean: degrees.reduce((a, b) => a + b, 0) / degrees.length,
    taxiOnlyShare: stations.filter((s) => !stops.has(s.id)).length / stations.length,
    diameterAll,
    meanPathAll: count ? sum / count : 0,
    diameterTaxi,
    articulationAll: cpAll.articulation,
    bridgesAll: cpAll.bridges,
    bridgesTaxi: cpTaxi.bridges,
    hopLengths: { bus: hop('bus'), metro: hop('metro'), ferry: hop('ferry') },
    metroHubs: [...metroDeg.values()].filter((d) => d >= 3).length,
    minSpacing,
    minClearance,
  };
}

/** 合格基準の帯。標準値は、最初のマップ(オリジナル)の実測から決めた */
export interface Profile {
  stations: [number, number];
  taxiDegreeMin: number;
  taxiDegreeMean: [number, number];
  taxiOnlyShare: [number, number];
  maxBridgesTaxi: number;
  maxDiameterAll: number;
  meanPathAll: [number, number];
  /** 非タクシー辺の両端の、タクシーでの距離の範囲 */
  busHop: [number, number];
  metroHopMin: number;
  /** 鉄道の辺の長さの中央値の下限(最小を緩めたマップでも、全体として長距離であることを保証する) */
  metroHopMedianMin: number;
  ferryHopMin: number;
  minMetroHubs: number;
  minSpacing: number;
  minClearance: number;
}

export const DEFAULT_PROFILE: Profile = {
  stations: [42, 58],
  taxiDegreeMin: 2,
  taxiDegreeMean: [2.8, 3.6],
  taxiOnlyShare: [0.35, 0.55],
  maxBridgesTaxi: 2,
  maxDiameterAll: 7,
  meanPathAll: [2.6, 3.6],
  busHop: [2, 4],
  metroHopMin: 3,
  metroHopMedianMin: 3,
  ferryHopMin: 2,
  minMetroHubs: 2,
  minSpacing: 58,
  minClearance: 28,
};

/** 合格基準を破っている点の説明(なければ空) */
export function checkProfile(m: BoardMetrics, p: Profile = DEFAULT_PROFILE): string[] {
  const out: string[] = [];
  const within = (name: string, v: number, [lo, hi]: [number, number], unit = ''): void => {
    if (v < lo || v > hi) out.push(`${name}が範囲外: ${v.toFixed(2)}${unit}(${lo}〜${hi})`);
  };
  within('駅数', m.stationCount, p.stations);
  if (m.taxiDegreeMin < p.taxiDegreeMin) out.push(`タクシー次数の最小が小さすぎる: ${m.taxiDegreeMin}(${p.taxiDegreeMin}以上)`);
  within('タクシー次数の平均', m.taxiDegreeMean, p.taxiDegreeMean);
  within('タクシー専用の駅の割合', m.taxiOnlyShare, p.taxiOnlyShare);
  if (m.articulationAll > 0) out.push(`全手段の網に関節点がある: ${m.articulationAll}個(0であること)`);
  if (m.bridgesAll > 0) out.push(`全手段の網に橋がある: ${m.bridgesAll}本(0であること)`);
  if (m.bridgesTaxi > p.maxBridgesTaxi) out.push(`タクシーだけの網の橋が多い: ${m.bridgesTaxi}本(${p.maxBridgesTaxi}本まで)`);
  if (m.diameterAll > p.maxDiameterAll) out.push(`全手段の直径が大きい: ${m.diameterAll}(${p.maxDiameterAll}以下)`);
  within('全手段の平均最短手数', m.meanPathAll, p.meanPathAll);
  const bad = (name: string, hops: number[], ok: (h: number) => boolean, rule: string): void => {
    const ng = hops.filter((h) => !ok(h));
    if (ng.length) out.push(`${name}の辺に、${rule}を破るものが${ng.length}本ある(両端のタクシー距離: ${ng.join(',')})`);
  };
  bad('バス', m.hopLengths.bus, (h) => h >= p.busHop[0] && h <= p.busHop[1], `タクシー距離${p.busHop[0]}〜${p.busHop[1]}`);
  bad('鉄道', m.hopLengths.metro, (h) => h >= p.metroHopMin, `タクシー距離${p.metroHopMin}以上`);
  if (m.hopLengths.metro.length) {
    const sorted = [...m.hopLengths.metro].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    if (median < p.metroHopMedianMin) out.push(`鉄道の辺の長さの中央値が短い: ${median}(${p.metroHopMedianMin}以上)`);
  }
  bad('船', m.hopLengths.ferry, (h) => h >= p.ferryHopMin, `タクシー距離${p.ferryHopMin}以上`);
  if (m.metroHubs < p.minMetroHubs) out.push(`鉄道の乗換ハブ(3本以上)が少ない: ${m.metroHubs}(${p.minMetroHubs}以上)`);
  if (m.minSpacing < p.minSpacing) out.push(`駅どうしが近すぎる: ${m.minSpacing.toFixed(0)}px(${p.minSpacing}px以上)`);
  if (m.minClearance < p.minClearance) out.push(`線が他の駅に近すぎる: ${m.minClearance.toFixed(0)}px(${p.minClearance}px以上)`);
  return out;
}
