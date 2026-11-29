/** オリジナル(練習用)マップ: 5列×10行に近い架空の街。ルールを覚えたり、実在マップとのバランス比較に使う。 */
import { BOARD } from '../game/board';
import type { MapDef } from './index';
import { originalBackgroundSvg } from './originalBackground';

export const ORIGINAL: MapDef = {
  board: BOARD,
  subtitle: '架空の街。ルールを覚える練習用です。',
  background: originalBackgroundSvg,
  ruleNotes: {
    bus: '緑の線。駅の下に緑の■がある駅で使えます。<b>2〜3マス先</b>へ一気に飛べて、タクシーでは直接行けない駅にも行けます。',
    metro:
      '赤い線。駅の下に赤の■がある駅で使え、<b>4マス以上</b>の長距離を移動します。<b>駅23と38は乗換ハブ</b>で、行き先が4駅・3駅あります。バスの停車駅でもあります。',
  },
};
