/**
 * 盤面のスクロール位置の決め方(DOMに触れない純粋な関数)。
 *
 * 隠し情報との関係: 逃走者本人の画面は、自分の駅を中心にスクロールしてある。
 * そこから他の人にも見える画面へ切り替えるとき、そのスクロール位置を引き継ぐと
 * 「逃走者がどの列にいたか」が画面から読み取れてしまう。だから leavingPrivate のときは、
 * 直前のスクロール位置(keep)を使わず、盤面の中央に戻す。
 */
export interface ScrollInput {
  /** この画面で中心に表示する駅の座標(盤面座標 1000x700)。なければ null */
  centerOn: { x: number; y: number } | null;
  /** 逃走者本人の画面から、他の人にも見える画面へ切り替わったところか */
  leavingPrivate: boolean;
  /** 直前の画面のスクロール位置(なければ null) */
  keep: { left: number; top: number } | null;
  scrollWidth: number;
  scrollHeight: number;
  clientWidth: number;
  clientHeight: number;
}

/** 設定するスクロール位置。変更しないときは null */
export function nextScroll(i: ScrollInput): { left: number; top: number } | null {
  if (i.centerOn) {
    return {
      left: (i.centerOn.x / 1000) * i.scrollWidth - i.clientWidth / 2,
      top: (i.centerOn.y / 700) * i.scrollHeight - i.clientHeight / 2,
    };
  }
  if (i.leavingPrivate) {
    return { left: (i.scrollWidth - i.clientWidth) / 2, top: (i.scrollHeight - i.clientHeight) / 2 };
  }
  return i.keep;
}
