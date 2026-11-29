/**
 * Botの手番を進める係。時計とタイマーは外から渡す(テストでは偽物を渡す)。
 *
 * ・Botの手は、いまの処理を返し終えてから(0msのタイマーで)決め、決めるのにかかった時間を差し引いて待つ。
 *   どの手番も約 BOT_DELAY で指すので、考えた時間(=逃走者Botが秘密の位置からどれだけ考えたか)が、
 *   手が届くまでの時間からも、直前に手を送った人への応答の速さからも漏れない。
 *   (考えている間はイベントループが止まるので、その間に届いた別の要求は待たされる。これを消すにはワーカーが要る)
 * ・勝敗が決まったら RESULT_DELAY 待って、結果画面の段階(phase: 'ended')に進める(最後の手を盤面で見せる間)。
 * ・予約は (ゲームの番号, seq) で見分ける。ゲームが作り直されたり手が進んだりした古い予約は、捨てる。
 *
 * 状態が変わるたびに poke() を呼ぶこと(GameHost の onChange から)。
 */
import { chooseMove } from '../../src/game/bot';
import type { Rng } from '../../src/game/rng';
import type { GameHost } from './session';

/** Botが1手指すまでの時間(ミリ秒)。1台で遊ぶとき(src/ui/state.ts の BOT_DELAY)と同じ */
export const BOT_DELAY = 800;
/** 勝敗が決まってから結果画面にするまでの時間(ミリ秒)。1台で遊ぶとき(src/ui/app.ts)と同じ */
export const RESULT_DELAY = 1000;

export interface Clock {
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

export class BotDriver {
  private pending: { key: string; handle: unknown } | null = null;

  constructor(
    private readonly host: GameHost,
    private readonly clock: Clock,
    private readonly rng: Rng,
  ) {}

  /** いまの局面を見て、必要ならBotの手か結果画面への切り替えを予約する */
  poke(): void {
    const bot = this.host.botTurn();
    const resultGen = bot ? null : this.host.resultPending();
    const key = bot ? `bot:${bot.gen}:${bot.seq}` : resultGen !== null ? `result:${resultGen}` : '';
    if (this.pending?.key === key) return; // すでに予約してある
    this.cancel();
    if (bot) {
      // 考えるのは、いまの処理(人間の手の受け付けなど)を返し終えてから。
      // その場で考えると、手を送った人への応答が考えた時間だけ遅れ、そこから秘密が漏れるため
      const t0 = this.clock.now();
      this.schedule(key, 0, () => {
        const cur = this.host.botTurn();
        if (!cur || cur.gen !== bot.gen || cur.seq !== bot.seq) return;
        const mv = chooseMove(cur.state, cur.board, this.rng);
        const wait = Math.max(0, BOT_DELAY - (this.clock.now() - t0));
        this.schedule(key, wait, () => this.host.applyBotMove(bot.gen, bot.seq, mv));
      });
    } else if (resultGen !== null) {
      this.schedule(key, RESULT_DELAY, () => this.host.showResult(resultGen));
    }
  }

  /** 予約を取り消す(サーバーを止めるときなど) */
  cancel(): void {
    if (this.pending) this.clock.clearTimeout(this.pending.handle);
    this.pending = null;
  }

  private schedule(key: string, ms: number, fn: () => void): void {
    const entry = { key, handle: undefined as unknown };
    entry.handle = this.clock.setTimeout(() => {
      if (this.pending === entry) this.pending = null;
      fn(); // 古い予約なら host 側が無視する
    }, ms);
    this.pending = entry;
  }
}
