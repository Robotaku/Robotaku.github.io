import { describe, it, expect } from 'vitest';
import { BOARD } from '../src/game/board';
import type { Mode } from '../src/game/types';

const ids = BOARD.stations.map((s) => s.id);
const idSet = new Set(ids);
const N = BOARD.stations.length;

/** 駅 id の無向隣接(モード指定があればそれのみ) */
function neighbors(id: number, mode?: Mode): Set<number> {
  const out = new Set<number>();
  for (const e of BOARD.edges) {
    if (mode && e.mode !== mode) continue;
    if (e.a === id) out.add(e.b);
    if (e.b === id) out.add(e.a);
  }
  return out;
}

/** 連結成分の数を数える(BFS) */
function componentCount(nodes: number[], adj: (id: number) => Set<number>): number {
  const seen = new Set<number>();
  let count = 0;
  for (const start of nodes) {
    if (seen.has(start)) continue;
    count += 1;
    const queue = [start];
    seen.add(start);
    while (queue.length) {
      const cur = queue.shift()!;
      for (const nb of adj(cur)) {
        if (!seen.has(nb)) {
          seen.add(nb);
          queue.push(nb);
        }
      }
    }
  }
  return count;
}

describe('BOARD: 駅', () => {
  it('駅数は40〜60', () => {
    expect(N).toBeGreaterThanOrEqual(40);
    expect(N).toBeLessThanOrEqual(60);
  });

  it('idは1..Nで連続し、重複がない', () => {
    expect(new Set(ids).size).toBe(N);
    expect(Math.min(...ids)).toBe(1);
    expect(Math.max(...ids)).toBe(N);
    expect([...ids].sort((a, b) => a - b)).toEqual(Array.from({ length: N }, (_, i) => i + 1));
  });
});

describe('BOARD: エッジ', () => {
  it('全エッジの端点が存在し、自己ループがない', () => {
    for (const e of BOARD.edges) {
      expect(idSet.has(e.a), `端点 ${e.a} が存在しない`).toBe(true);
      expect(idSet.has(e.b), `端点 ${e.b} が存在しない`).toBe(true);
      expect(e.a, `自己ループ ${e.a}-${e.b} (${e.mode})`).not.toBe(e.b);
    }
  });

  it('(a,b,mode) の組に重複がない(向きは無視)', () => {
    const keys = BOARD.edges.map((e) => {
      const [lo, hi] = e.a < e.b ? [e.a, e.b] : [e.b, e.a];
      return `${lo}-${hi}-${e.mode}`;
    });
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('BOARD: 連結性と手段', () => {
  it('全駅が taxi で2本以上のエッジを持つ', () => {
    for (const id of ids) {
      const deg = BOARD.edges.filter((e) => e.mode === 'taxi' && (e.a === id || e.b === id)).length;
      expect(deg, `駅 ${id} の taxi 本数`).toBeGreaterThanOrEqual(2);
    }
  });

  it('全駅が(全手段で)連結', () => {
    expect(componentCount(ids, (id) => neighbors(id))).toBe(1);
  });

  it('bus 駅は10以上', () => {
    const busStations = new Set(BOARD.edges.filter((e) => e.mode === 'bus').flatMap((e) => [e.a, e.b]));
    expect(busStations.size).toBeGreaterThanOrEqual(10);
  });

  it('metro 駅は4以上', () => {
    const metroStations = new Set(BOARD.edges.filter((e) => e.mode === 'metro').flatMap((e) => [e.a, e.b]));
    expect(metroStations.size).toBeGreaterThanOrEqual(4);
  });

  it('metro 駅はすべて bus 駅でもある', () => {
    const busStations = new Set(BOARD.edges.filter((e) => e.mode === 'bus').flatMap((e) => [e.a, e.b]));
    const metroStations = new Set(BOARD.edges.filter((e) => e.mode === 'metro').flatMap((e) => [e.a, e.b]));
    for (const id of metroStations) {
      expect(busStations.has(id), `metro 駅 ${id} は bus 駅ではない`).toBe(true);
    }
  });
});

describe('BOARD: 開始位置', () => {
  it('fugitiveStarts と chaserStarts は存在する駅を指す', () => {
    for (const id of [...BOARD.fugitiveStarts, ...BOARD.chaserStarts]) {
      expect(idSet.has(id), `開始駅 ${id} が存在しない`).toBe(true);
    }
  });

  it('fugitiveStarts と chaserStarts は互いに重複しない', () => {
    const overlap = BOARD.fugitiveStarts.filter((id) => BOARD.chaserStarts.includes(id));
    expect(overlap).toEqual([]);
  });

  it('chaserStarts は7個以上', () => {
    expect(BOARD.chaserStarts.length).toBeGreaterThanOrEqual(7);
  });
});

/** タクシー辺だけを使い、from から各駅への最短距離(BFS)を求める */
function taxiDistances(from: number): Map<number, number> {
  const dist = new Map<number, number>([[from, 0]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const nb of neighbors(cur, 'taxi')) {
      if (!dist.has(nb)) {
        dist.set(nb, dist.get(cur)! + 1);
        queue.push(nb);
      }
    }
  }
  return dist;
}

/** 指定モードの路線について、駅ごとの本数を数える */
function lineCount(mode: Mode): Map<number, number> {
  const count = new Map<number, number>();
  for (const e of BOARD.edges) {
    if (e.mode !== mode) continue;
    count.set(e.a, (count.get(e.a) ?? 0) + 1);
    count.set(e.b, (count.get(e.b) ?? 0) + 1);
  }
  return count;
}

/** 駅 id の組を向きを無視したキーにする */
function pairKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

describe('BOARD: 路線の長さ・乗換・開始位置', () => {
  it('バス辺の両端はタクシー距離2以上3以下(タクシーで隣接していない)', () => {
    for (const e of BOARD.edges.filter((x) => x.mode === 'bus')) {
      const d = taxiDistances(e.a).get(e.b);
      expect(d, `bus ${e.a}-${e.b} のタクシー距離`).toBeGreaterThanOrEqual(2);
      expect(d, `bus ${e.a}-${e.b} のタクシー距離`).toBeLessThanOrEqual(3);
    }
  });

  it('地下鉄辺の両端はタクシー距離4以上', () => {
    for (const e of BOARD.edges.filter((x) => x.mode === 'metro')) {
      const d = taxiDistances(e.a).get(e.b);
      expect(d, `metro ${e.a}-${e.b} のタクシー距離`).toBeGreaterThanOrEqual(4);
    }
  });

  it('地下鉄の停車駅はすべてバスの停車駅でもある(乗換)', () => {
    const busStations = new Set(BOARD.edges.filter((e) => e.mode === 'bus').flatMap((e) => [e.a, e.b]));
    const metroStations = new Set(BOARD.edges.filter((e) => e.mode === 'metro').flatMap((e) => [e.a, e.b]));
    for (const id of metroStations) {
      expect(busStations.has(id), `metro 駅 ${id} は bus 駅ではない`).toBe(true);
    }
  });

  it('地下鉄の本数3以上の駅(ハブ)が2つ以上、そのうち本数4の駅が1つ。バスの本数3以上の駅は3つ以上', () => {
    const metro = lineCount('metro');
    const hubs = [...metro.values()].filter((n) => n >= 3);
    expect(hubs.length).toBeGreaterThanOrEqual(2);
    expect(hubs.filter((n) => n === 4).length).toBe(1);

    const bus = lineCount('bus');
    const busHubs = [...bus.values()].filter((n) => n >= 3);
    expect(busHubs.length).toBeGreaterThanOrEqual(3);
  });

  it('バス辺・地下鉄辺は、タクシー辺と同じ(a,b)の組を持たない', () => {
    const taxiPairs = new Set(BOARD.edges.filter((e) => e.mode === 'taxi').map((e) => pairKey(e.a, e.b)));
    for (const e of BOARD.edges.filter((x) => x.mode === 'bus' || x.mode === 'metro')) {
      expect(taxiPairs.has(pairKey(e.a, e.b)), `${e.mode} ${e.a}-${e.b} はタクシー辺と同じ組`).toBe(false);
    }
  });

  it('fugitiveStarts と chaserStarts の駅は、バス・地下鉄・船のどの停車駅でもない', () => {
    const transitStations = new Set(
      BOARD.edges.filter((e) => e.mode === 'bus' || e.mode === 'metro' || e.mode === 'ferry').flatMap((e) => [e.a, e.b]),
    );
    for (const id of [...BOARD.fugitiveStarts, ...BOARD.chaserStarts]) {
      expect(transitStations.has(id), `開始駅 ${id} は公共交通の停車駅`).toBe(false);
    }
  });

  it('バス・地下鉄の路線に自己ループ・重複辺がない', () => {
    const lines = BOARD.edges.filter((e) => e.mode === 'bus' || e.mode === 'metro');
    for (const e of lines) {
      expect(e.a, `自己ループ ${e.a}-${e.b} (${e.mode})`).not.toBe(e.b);
    }
    const keys = lines.map((e) => pairKey(e.a, e.b));
    expect(new Set(keys).size, '路線の重複辺').toBe(keys.length);
  });

  it('逃走者の開始駅は、追跡者の開始駅のどれとも(船を除く路線で)隣接しない', () => {
    const nonFerryNeighbors = (id: number): Set<number> => {
      const out = new Set<number>();
      for (const e of BOARD.edges) {
        if (e.mode === 'ferry') continue;
        if (e.a === id) out.add(e.b);
        if (e.b === id) out.add(e.a);
      }
      return out;
    };
    for (const f of BOARD.fugitiveStarts) {
      const adjacentChasers = [...nonFerryNeighbors(f)].filter((nb) => BOARD.chaserStarts.includes(nb));
      expect(adjacentChasers, `逃走者開始駅 ${f} に隣接する追跡者開始駅`).toEqual([]);
      expect(nonFerryNeighbors(f).size, `逃走者開始駅 ${f} の船を除く隣接駅数`).toBeGreaterThanOrEqual(2);
    }
  });
});
