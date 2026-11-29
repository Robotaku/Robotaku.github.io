/** 地名ラベルの配置: 名前のあるマップで、ラベルが盤面の外に出ず、重なりが少ないこと */
import { describe, it, expect } from 'vitest';
import { MAPS } from '../src/maps';
import { layoutLabels, overlappingPairs } from '../src/ui/labels';

for (const map of MAPS) {
  describe(`地名ラベルの配置 [${map.board.title}]`, () => {
    const labels = layoutLabels(map.board);
    const named = map.board.stations.filter((s) => s.name);

    it('名前のある駅ぶんだけラベルができる(名前のないマップでは空)', () => {
      expect(labels.length).toBe(named.length);
    });

    it('ラベルどうしの重なりは、全体の1割未満', () => {
      expect(overlappingPairs(labels)).toBeLessThanOrEqual(Math.floor(named.length * 0.1));
    });

    it('ラベルは盤面(1000x700)の外にはみ出さない', () => {
      for (const l of labels) {
        expect(l.box.x0, l.text).toBeGreaterThanOrEqual(-1);
        expect(l.box.y0, l.text).toBeGreaterThanOrEqual(-1);
        expect(l.box.x1, l.text).toBeLessThanOrEqual(1001);
        expect(l.box.y1, l.text).toBeLessThanOrEqual(701);
      }
    });
  });
}
