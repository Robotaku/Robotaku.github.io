/**
 * 京都マップ。盤面データは scripts/buildMap.ts が src/maps/kyotoSpec.ts から自動生成する(kyotoData.ts)。
 * 実在の駅・名所を約50か所に厳選した「デフォルメ」で、正確な地図ではない。出典は README を参照。
 */
import type { MapDef } from './index';
import { KYOTO_BACKGROUND, KYOTO_BOARD } from './kyotoData';
import { KYOTO_SPEC } from './kyotoSpec';

export const KYOTO: MapDef = {
  board: KYOTO_BOARD,
  subtitle: '実在の駅・名所をもとにした京都。鴨川や桂川、東山・北山・西山に囲まれた盆地です。',
  background: () => KYOTO_BACKGROUND,
  // このマップだけ緩めている合格基準(理由は kyotoSpec.ts)
  profile: KYOTO_SPEC.profile,
  ruleNotes: {
    bus: '緑の線。市バス・京都バスなどの幹線を、主要な地点どうしに簡略化したものです。<b>2〜4つ先</b>へ一気に飛べます。',
    metro:
      '赤い線。京都市営地下鉄・JR・京阪・阪急などの主要な駅どうしを結ぶ<b>急行</b>(途中の駅は省略)で、長距離を移動します。乗換ハブ(行き先が3つ以上ある駅)は<b>{hubs}</b>です。',
  },
};
