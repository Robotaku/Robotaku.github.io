/**
 * 京都マップ。盤面データは scripts/buildMap.ts が src/maps/kyotoSpec.ts から自動生成する(kyotoData.ts)。
 * 実在の駅・名所を約50か所に厳選した「デフォルメ」で、正確な地図ではない。出典は README を参照。
 */
import type { RuleSet } from '../game/types';
import type { MapDef } from './index';
import { KYOTO_BACKGROUND, KYOTO_BOARD } from './kyotoData';
import { KYOTO_SPEC } from './kyotoSpec';

/**
 * 京都のゲームバランス。Bot同士の対戦(各300〜400戦)で測って決めた。結果は README の「京都のバランス」。
 * 目標: 人間の逃走者 対 追跡者3人(つよい1+ふつう2)で、逃走者の勝率が約5割。
 * ・追跡者2人: 位置公開を6回に増やし(3・7・11・15・19・24手目)、ブラック1枚(ふつう2で約48%)
 * ・追跡者3人: 位置公開を遅く・少なくし(5・12・19・24手目)、ブラックチケットを4枚に増やす
 * ・追跡者4人以上: 同じ公開に、ブラック6枚・2×カード3枚(それでも追跡者有利。人数が多いため)
 */
const KYOTO_RULES: Partial<RuleSet> = {
  blackTickets: (n) => (n <= 2 ? 1 : n === 3 ? 4 : 6),
  doubleCards: (n) => (n <= 2 ? 1 : n === 3 ? 2 : 3),
  revealRoundsFor: (n) => (n <= 2 ? [3, 7, 11, 15, 19, 24] : [5, 12, 19, 24]),
};

export const KYOTO: MapDef = {
  board: { ...KYOTO_BOARD, rules: KYOTO_RULES },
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
