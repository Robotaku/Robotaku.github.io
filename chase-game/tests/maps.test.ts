/**
 * 全マップに共通の検査(マップを増やすと、自動でここに入る)。
 * ・合格基準(maps/metrics.ts)を満たすこと
 * ・盤面データとして正しいこと(駅・辺・開始位置・地名)
 * 駅番号を直書きした、オリジナル固有の検査は tests/board.test.ts にある。
 */
import { describe, it, expect } from 'vitest';
import { MAX_SEATS } from '../src/game/config';
import { adjacency } from '../src/game/rules';
import type { Board } from '../src/game/types';
import { MAPS } from '../src/maps';
import { DEFAULT_PROFILE, analyzeBoard, checkProfile, cutPointsAndBridges } from '../src/maps/metrics';

for (const map of MAPS) {
  const board = map.board;

  describe(`マップ共通の検査 [${board.title}]`, () => {
    it('「遊べるデフォルメ」の合格基準を、1つも破っていない', () => {
      expect(checkProfile(analyzeBoard(board), { ...DEFAULT_PROFILE, ...map.profile })).toEqual([]);
    });

    it('駅: idは1からNまで連続し重複がなく、座標は盤面(1000x700)の中にある', () => {
      const ids = board.stations.map((s) => s.id).sort((a, b) => a - b);
      expect(ids).toEqual(ids.map((_, i) => i + 1));
      for (const s of board.stations) {
        expect(s.x).toBeGreaterThanOrEqual(0);
        expect(s.x).toBeLessThanOrEqual(1000);
        expect(s.y).toBeGreaterThanOrEqual(0);
        expect(s.y).toBeLessThanOrEqual(700);
      }
    });

    it('辺: 端点が存在し、自己ループ・重複がない', () => {
      const ids = new Set(board.stations.map((s) => s.id));
      const seen = new Set<string>();
      for (const e of board.edges) {
        expect(ids.has(e.a) && ids.has(e.b)).toBe(true);
        expect(e.a).not.toBe(e.b);
        const key = `${Math.min(e.a, e.b)}-${Math.max(e.a, e.b)}-${e.mode}`;
        expect(seen.has(key), key).toBe(false);
        seen.add(key);
      }
    });

    it('地名: 名前を持つ駅は、読み(かな)も持ち、名前は重複しない。名前の有無はマップ全体でそろっている', () => {
      const named = board.stations.filter((s) => s.name);
      expect([0, board.stations.length]).toContain(named.length); // 一部の駅だけ名前があることはない
      for (const s of named) {
        expect(s.name!.trim().length, `駅${s.id}`).toBeGreaterThan(0);
        expect(s.kana?.trim().length ?? 0, `${s.name}の読み`).toBeGreaterThan(0);
      }
      expect(new Set(named.map((s) => s.name)).size).toBe(named.length);
    });

    it('開始位置: 候補が存在し重ならず、乗換駅(バス・地下鉄・船の駅)を避け、逃走者と追跡者の開始駅が隣り合わない', () => {
      const ids = new Set(board.stations.map((s) => s.id));
      expect(board.fugitiveStarts.length).toBeGreaterThanOrEqual(3);
      expect(board.chaserStarts.length).toBeGreaterThanOrEqual(MAX_SEATS - 1); // 追跡者が最大の人数でも足りる
      for (const id of [...board.fugitiveStarts, ...board.chaserStarts]) expect(ids.has(id)).toBe(true);
      expect(board.fugitiveStarts.filter((f) => board.chaserStarts.includes(f))).toEqual([]);
      const stops = new Set<number>();
      for (const e of board.edges) if (e.mode !== 'taxi') (stops.add(e.a), stops.add(e.b));
      for (const id of [...board.fugitiveStarts, ...board.chaserStarts]) expect(stops.has(id), `駅${id}`).toBe(false);
      const adj = adjacency(board);
      for (const f of board.fugitiveStarts) {
        const near = new Set(adj[f].filter((e) => e.mode !== 'ferry').map((e) => e.to));
        for (const c of board.chaserStarts) expect(near.has(c), `${f}と${c}`).toBe(false);
      }
    });

    it('ルールの上書き(rules)がある場合、チケット・手数が正の値になっている', () => {
      const r = board.rules;
      if (!r) return;
      if (r.revealRounds) expect(r.revealRounds.every((n) => n >= 1 && n <= (r.maxRounds ?? 24))).toBe(true);
      for (const t of [r.chaserTickets, r.fugitiveTickets]) if (t) expect(Object.values(t).every((n) => n >= 0)).toBe(true);
    });
  });
}

describe('合格基準の検査そのものが正しい(手作りの小さな盤面で確認)', () => {
  /** 駅を一列に並べた盤面(タクシーでつないだ一本道) */
  const line = (n: number, extra: Board['edges'] = []): Board => ({
    id: 'line',
    title: '一本道',
    stations: Array.from({ length: n }, (_, i) => ({ id: i + 1, x: 100 + i * 120, y: 300 })),
    edges: [...Array.from({ length: n - 1 }, (_, i) => ({ a: i + 1, b: i + 2, mode: 'taxi' as const })), ...extra],
    fugitiveStarts: [1],
    chaserStarts: [n],
  });

  it('一本道は、すべての辺が橋で、端以外の駅が関節点になる', () => {
    const m = analyzeBoard(line(5));
    expect(m.bridgesTaxi).toBe(4);
    expect(m.articulationAll).toBe(3);
    expect(m.diameterTaxi).toBe(4);
    expect(checkProfile(m).some((v) => v.includes('関節点'))).toBe(true);
  });

  it('輪(環状)にすると、関節点も橋もなくなる', () => {
    const ring = line(5, [{ a: 5, b: 1, mode: 'taxi' }]);
    const m = analyzeBoard(ring);
    expect(m.bridgesTaxi).toBe(0);
    expect(m.articulationAll).toBe(0);
    expect(m.diameterTaxi).toBe(2);
  });

  it('バス・鉄道・船の辺の長さ(両端のタクシー距離)と、停車駅の割合を測れる', () => {
    const b = line(6, [
      { a: 1, b: 3, mode: 'bus' }, // タクシー距離2
      { a: 1, b: 6, mode: 'metro' }, // タクシー距離5
    ]);
    const m = analyzeBoard(b);
    expect(m.hopLengths.bus).toEqual([2]);
    expect(m.hopLengths.metro).toEqual([5]);
    expect(m.taxiOnlyShare).toBeCloseTo(3 / 6, 9); // 1・3・6 が停車駅
  });

  it('線が他の駅に近づきすぎていると、間隔の基準で検出する', () => {
    // 1-3 のバスが、間の駅2の真上を通る
    const m = analyzeBoard(line(3, [{ a: 1, b: 3, mode: 'bus' }]));
    expect(m.minClearance).toBeLessThan(1);
    expect(checkProfile(m).some((v) => v.includes('近すぎる'))).toBe(true);
  });

  it('関節点・橋の計算(Y字の木)', () => {
    const adj = new Map<number, Set<number>>([
      [1, new Set([2])],
      [2, new Set([1, 3, 4])],
      [3, new Set([2])],
      [4, new Set([2])],
    ]);
    expect(cutPointsAndBridges(adj)).toEqual({ articulation: 1, bridges: 3 });
  });
});

describe('船は、追跡者が通常の手段で行くより近道になっている', () => {
  it('どのマップでも、船の両端の「船を使わない最短手数」が2以上', async () => {
    const { distanceMatrix } = await import('../src/game/distance');
    for (const map of MAPS) {
      const d = distanceMatrix(map.board);
      for (const e of map.board.edges.filter((x) => x.mode === 'ferry')) {
        expect(d[e.a][e.b], `${map.board.title} 船${e.a}-${e.b}`).toBeGreaterThanOrEqual(2);
      }
    }
  });
});
