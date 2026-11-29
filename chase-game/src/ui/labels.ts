/**
 * 地名ラベルの配置(DOMに触れない純粋な関数)。
 *
 * 約50個の地名を盤面に出すと、そのままでは重なる。各地点について、右・左・上・下の候補のうち、
 * すでに置いたラベル・駅の丸・盤面の外に最も重ならない位置を、込み合った地点から順に選ぶ。
 */
import type { Board } from '../game/types';

export interface Label {
  id: number;
  text: string;
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
  /** 文字の外接長方形(重なりの検査用) */
  box: { x0: number; y0: number; x1: number; y1: number };
}

export const LABEL_FONT = 12;
const NODE_R = 17; // 駅の丸(半径15)に余裕を足した半径

interface Box { x0: number; y0: number; x1: number; y1: number }

const overlapArea = (a: Box, b: Box): number => {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 0 && h > 0 ? w * h : 0;
};

/** 日本語は全角が中心なので、1文字を文字サイズ分の幅として数える */
const textWidth = (text: string): number => text.length * LABEL_FONT;

export function layoutLabels(board: Board, width = 1000, height = 700): Label[] {
  const named = board.stations.filter((s) => s.name);
  const degree = new Map<number, number>();
  for (const e of board.edges) for (const id of [e.a, e.b]) degree.set(id, (degree.get(id) ?? 0) + 1);

  const nodeBoxes = board.stations.map<Box>((s) => ({ x0: s.x - NODE_R, y0: s.y - NODE_R, x1: s.x + NODE_R, y1: s.y + NODE_R + 8 }));
  const placed: Box[] = [];
  const out: Label[] = [];

  // 込み合った(線の多い)地点から先に置く
  const order = [...named].sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) || a.id - b.id);
  for (const s of order) {
    const w = textWidth(s.name!);
    const h = LABEL_FONT + 2;
    const cands: { x: number; y: number; anchor: Label['anchor']; box: Box; pref: number }[] = [
      { x: s.x + NODE_R + 3, y: s.y + 4, anchor: 'start', box: { x0: s.x + NODE_R + 1, y0: s.y - h / 2, x1: s.x + NODE_R + 5 + w, y1: s.y + h / 2 }, pref: 0 },
      { x: s.x - NODE_R - 3, y: s.y + 4, anchor: 'end', box: { x0: s.x - NODE_R - 5 - w, y0: s.y - h / 2, x1: s.x - NODE_R - 1, y1: s.y + h / 2 }, pref: 2 },
      { x: s.x, y: s.y - NODE_R - 5, anchor: 'middle', box: { x0: s.x - w / 2, y0: s.y - NODE_R - 5 - h + 3, x1: s.x + w / 2, y1: s.y - NODE_R - 2 }, pref: 4 },
      { x: s.x, y: s.y + NODE_R + 17, anchor: 'middle', box: { x0: s.x - w / 2, y0: s.y + NODE_R + 4, x1: s.x + w / 2, y1: s.y + NODE_R + 4 + h }, pref: 6 },
    ];
    let best = cands[0];
    let bestScore = Infinity;
    for (const c of cands) {
      let score = c.pref;
      for (const p of placed) score += overlapArea(c.box, p) * 3; // 他のラベルとの重なりは強く避ける
      nodeBoxes.forEach((nb, i) => {
        if (board.stations[i].id !== s.id) score += overlapArea(c.box, nb) * 2; // 他の駅の丸にかかるのも避ける
      });
      // 盤面の外にはみ出すのは避ける
      const outX = Math.max(0, -c.box.x0) + Math.max(0, c.box.x1 - width);
      const outY = Math.max(0, -c.box.y0) + Math.max(0, c.box.y1 - height);
      score += (outX + outY) * 20;
      if (score < bestScore) ((bestScore = score), (best = c));
    }
    placed.push(best.box);
    out.push({ id: s.id, text: s.name!, x: best.x, y: best.y, anchor: best.anchor, box: best.box });
  }
  return out.sort((a, b) => a.id - b.id);
}

/** ラベルどうしが重なっている組の数(検査・調整用) */
export function overlappingPairs(labels: Label[]): number {
  let n = 0;
  for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) if (overlapArea(labels[i].box, labels[j].box) > 0) n++;
  return n;
}
