/**
 * マップの一覧。ゲームに出せるマップは、ここに登録する。
 *
 *  Board(game/types.ts) … 駅・路線・開始位置・ルールの数値。ゲームの処理に使う純粋なデータ
 *  MapDef               … Board に、画面だけが使うもの(説明・背景の絵・ルール文の言い回し)を足したもの
 */
import type { Board } from '../game/types';
import type { Profile } from './metrics';
import { KYOTO } from './kyoto';
import { ORIGINAL } from './original';

export interface MapDef {
  board: Board;
  /** マップ選択に出す一言の説明 */
  subtitle: string;
  /** 盤面の背景に描くSVGの断片(1000x700 の座標)。路線や駅より下に描く、見た目だけの装飾 */
  background: () => string;
  /** 合格基準(metrics.ts の DEFAULT_PROFILE)を、このマップだけ変える場合の上書き。変えた理由は README に書くこと */
  profile?: Partial<Profile>;
  /** ルール文の、このマップ固有の言い回し(HTMLの断片) */
  ruleNotes: {
    /** バスの説明 */
    bus: string;
    /** 地下鉄・鉄道の説明 */
    metro: string;
    /** 開始位置についての補足(なければ空) */
    starts?: string;
  };
}

/** ゲームに出せるマップ(先頭が標準) */
export const MAPS: MapDef[] = [ORIGINAL, KYOTO];

export function getMap(id: string): MapDef {
  return MAPS.find((m) => m.board.id === id) ?? MAPS[0];
}
