/**
 * オンライン対戦のゲーム1つ分(サーバーが持つ唯一の正しい状態)。Node にも DOM にも依存しない純粋なクラス。
 *
 *   ロビー: configure(管理者) → 各自が claim(席) でトークンを受け取る → start(管理者)
 *   対戦中: submitMove(トークン, 手) / Botの手番は botDriver.ts が進める
 *   終了後: again(同じ席でもう一度) / reset(ロビーに戻る)。どちらもトークンはそのまま使える
 *
 * ・乱数・トークンの作り方は外から渡す(テストで再現できるように)。時計やタイマーは使わない。
 * ・端末へ送るデータは viewFor() が views.ts に作らせる。ここでは組み立てない。
 * ・手を送った結果(MoveResult)は、秘密に依存しない理由だけを返す。
 * ・席(seat)とプレイヤー番号(player)は別物: createGame は逃走者を先頭(0)に、追跡者を席の順に並べ直す。
 */
import { MAX_SEATS, MIN_SEATS } from '../../src/game/config';
import { describeMove } from '../../src/game/describe';
import { applyMove, createGame, isLegal, validateSeats } from '../../src/game/rules';
import type { Rng } from '../../src/game/rng';
import { TICKET_KINDS } from '../../src/game/types';
import type { Board, Difficulty, GameState, Move, SeatConfig } from '../../src/game/types';
import { MAPS, getMap } from '../../src/maps';
import { dispName, esc } from '../../src/ui/format';
import type { MoveRequest, MoveResult, Phase, PublicMeta, SeatView, ServerView, Viewer } from './protocol';
import { buildView } from './views';

export interface HostDeps {
  rng: Rng;
  /** 推測できないトークンを作る(Node 側では crypto を使う) */
  newToken: () => string;
  /** テストで、秘密だけが違うゲームを作るために差し替える */
  createGame?: (board: Board, seats: readonly SeatConfig[], rng: Rng) => GameState;
  /** 状態(送るデータ)が変わるたびに呼ばれる */
  onChange?: () => void;
}

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

interface Slot {
  config: SeatConfig;
  token: string | null;
  /** 参加した人の名前(未参加なら null) */
  claimedName: string | null;
  /** つながっている端末の数 */
  connections: number;
}

/** 名前の最大文字数 */
export const NAME_MAX = 16;
const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];

/** 利用者が入力した名前の整形(HTMLに使う記号と制御文字を取り除き、長さを制限する) */
export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return [...raw.replace(/[<>&"'`\u0000-\u001f\u007f]/g, '').trim()].slice(0, NAME_MAX).join('');
}

/** 席の設定(外から届いたJSON)を検証して、正しい形にそろえる */
export function cleanSeats(raw: unknown): SeatConfig[] | string {
  if (!Array.isArray(raw)) return '席の設定が正しくありません。';
  if (raw.length < MIN_SEATS || raw.length > MAX_SEATS) return `席は${MIN_SEATS}〜${MAX_SEATS}つにしてください。`;
  const out: SeatConfig[] = [];
  for (const s of raw as Record<string, unknown>[]) {
    if (!s || typeof s !== 'object') return '席の設定が正しくありません。';
    if (s.role !== 'fugitive' && s.role !== 'chaser') return '役割が正しくありません。';
    const difficulty = DIFFICULTIES.includes(s.difficulty as Difficulty) ? (s.difficulty as Difficulty) : 'normal';
    out.push({ name: cleanName(s.name), isBot: s.isBot === true, role: s.role, difficulty: s.role === 'fugitive' && difficulty === 'hard' ? 'normal' : difficulty });
  }
  const errors = validateSeats(out);
  return errors.length ? errors.join(' ') : out;
}

const DEFAULT_SEATS: SeatConfig[] = [
  { name: 'プレイヤー1', isBot: false, role: 'fugitive', difficulty: 'normal' },
  { name: 'プレイヤー2', isBot: false, role: 'chaser', difficulty: 'normal' },
  { name: 'Bot1', isBot: true, role: 'chaser', difficulty: 'normal' },
];

export class GameHost {
  readonly adminToken: string;
  private readonly deps: HostDeps;
  private mapId: string = MAPS[0].board.id;
  private slots: Slot[];
  private state: GameState | null = null;
  private board: Board = MAPS[0].board;
  /** 席 → プレイヤー番号(対戦中だけ) */
  private seatToPlayer: number[] = [];
  private feed: string[] = [];
  private seq = 0;
  /** ゲームを作り直すたびに増える番号。古いタイマーを無効にするのに使う */
  private gen = 0;
  /** 結果画面を出す段階になったか(勝敗が決まってから少し後) */
  private resultShown = false;

  constructor(deps: HostDeps, init?: { mapId?: string; seats?: SeatConfig[] }) {
    this.deps = deps;
    this.adminToken = deps.newToken();
    this.slots = (init?.seats ?? DEFAULT_SEATS).map((config) => ({ config: { ...config, name: cleanName(config.name) }, token: null, claimedName: null, connections: 0 }));
    if (init?.mapId) this.mapId = getMap(init.mapId).board.id;
  }

  // ---------------------------------------------------------------- 見る

  get phase(): Phase {
    if (!this.state) return 'lobby';
    return this.state.winner && this.resultShown ? 'ended' : 'playing';
  }

  get generation(): number {
    return this.gen;
  }

  /** 公開してよい付帯情報 */
  publicMeta(): PublicMeta {
    const seats: SeatView[] = this.slots.map((s, i) => {
      const player = this.state ? this.seatToPlayer[i] : null;
      return {
        seat: i,
        role: s.config.role,
        isBot: player !== null ? this.state!.players[player].isBot : s.config.isBot,
        difficulty: s.config.difficulty,
        name: s.claimedName ?? s.config.name,
        claimed: s.token !== null,
        connected: s.connections > 0,
        player,
      };
    });
    return { mapId: this.mapId, phase: this.phase, seq: this.seq, seats, feed: this.feed.slice() };
  }

  /** トークンの人が見ている人としてだれか(管理用トークン・無効なトークン・なしも扱う) */
  viewerOf(token: string | undefined): Viewer {
    if (token && token === this.adminToken) return { seat: null, player: null, admin: true };
    const seat = this.seatOf(token);
    if (seat === null) return { seat: null, player: null, admin: false };
    return { seat, player: this.state ? this.seatToPlayer[seat] : null, admin: false };
  }

  /** トークンの人に送るデータ */
  viewFor(token: string | undefined): ServerView {
    return buildView(this.state, this.publicMeta(), this.viewerOf(token));
  }

  /** 参加用トークンの席(なければ null) */
  seatOf(token: string | undefined): number | null {
    if (!token) return null;
    const i = this.slots.findIndex((s) => s.token === token);
    return i < 0 ? null : i;
  }

  // ---------------------------------------------------------------- 参加

  claim(seat: number, rawName: unknown): Result<{ token: string }> {
    if (this.state) return { ok: false, error: '対戦が始まっているので参加できません。' };
    const s = this.slots[seat];
    if (!Number.isInteger(seat) || !s) return { ok: false, error: '席が見つかりません。' };
    if (s.config.isBot) return { ok: false, error: 'Botの席です。' };
    if (s.token !== null) return { ok: false, error: 'その席はすでに参加済みです。' };
    s.token = this.deps.newToken();
    s.claimedName = cleanName(rawName) || s.config.name;
    this.changed();
    return { ok: true, token: s.token };
  }

  /** つながった端末の数を数える(接続中の印に使う)。トークンが無効なら何もしない */
  connectionOpened(token: string | undefined): void {
    const seat = this.seatOf(token);
    if (seat === null) return;
    this.slots[seat].connections++;
    if (this.slots[seat].connections === 1) this.changed();
  }

  connectionClosed(token: string | undefined): void {
    const seat = this.seatOf(token);
    if (seat === null || this.slots[seat].connections === 0) return;
    this.slots[seat].connections--;
    if (this.slots[seat].connections === 0) this.changed();
  }

  // ---------------------------------------------------------------- 管理

  private isAdmin(token: unknown): boolean {
    return typeof token === 'string' && token === this.adminToken;
  }

  configure(admin: unknown, opts: { mapId?: unknown; seats?: unknown }): Result {
    if (!this.isAdmin(admin)) return { ok: false, error: '管理者ではありません。' };
    if (this.state) return { ok: false, error: '対戦中は設定を変えられません。' };
    if (opts.mapId !== undefined) {
      const m = MAPS.find((x) => x.board.id === opts.mapId);
      if (!m) return { ok: false, error: 'マップが見つかりません。' };
      this.mapId = m.board.id;
    }
    if (opts.seats !== undefined) {
      const seats = cleanSeats(opts.seats);
      if (typeof seats === 'string') return { ok: false, error: seats };
      // 人間のままの席は、参加をそのまま残す
      this.slots = seats.map((config, i) => {
        const old = this.slots[i];
        const keep = old && old.token !== null && !config.isBot;
        return { config, token: keep ? old.token : null, claimedName: keep ? old.claimedName : null, connections: keep ? old.connections : 0 };
      });
    }
    this.changed();
    return { ok: true };
  }

  /** 参加を取り消す(ロビーでだけ)。その席のトークンは無効になる */
  release(admin: unknown, seat: number): Result {
    if (!this.isAdmin(admin)) return { ok: false, error: '管理者ではありません。' };
    if (this.state) return { ok: false, error: '対戦中は取り消せません(作り直しは reissue)。' };
    const s = this.slots[seat];
    if (!s || s.token === null) return { ok: false, error: '参加済みの席ではありません。' };
    s.token = null;
    s.claimedName = null;
    s.connections = 0;
    this.changed();
    return { ok: true };
  }

  /** 参加済みの席のトークンを作り直す(端末を替えたいとき。古いトークンは無効になる) */
  reissue(admin: unknown, seat: number): Result<{ token: string }> {
    if (!this.isAdmin(admin)) return { ok: false, error: '管理者ではありません。' };
    const s = this.slots[seat];
    if (!s || s.token === null) return { ok: false, error: '参加済みの席ではありません。' };
    s.token = this.deps.newToken();
    s.connections = 0;
    this.changed();
    return { ok: true, token: s.token };
  }

  start(admin: unknown): Result {
    if (!this.isAdmin(admin)) return { ok: false, error: '管理者ではありません。' };
    if (this.state) return { ok: false, error: 'すでに対戦中です。' };
    return this.newGame();
  }

  /** 同じ席・同じトークンでもう一度 */
  again(admin: unknown): Result {
    if (!this.isAdmin(admin)) return { ok: false, error: '管理者ではありません。' };
    if (!this.state) return { ok: false, error: 'まだ対戦していません。' };
    return this.newGame();
  }

  /** ロビーに戻る(参加とトークンはそのまま) */
  reset(admin: unknown): Result {
    if (!this.isAdmin(admin)) return { ok: false, error: '管理者ではありません。' };
    this.state = null;
    this.seatToPlayer = [];
    this.feed = [];
    this.resultShown = false;
    this.gen++;
    this.seq++;
    this.changed();
    return { ok: true };
  }

  /** 対戦中に、人間の席をBotに替える(このゲームの間だけ。again で人間に戻る) */
  botify(admin: unknown, seat: number): Result {
    if (!this.isAdmin(admin)) return { ok: false, error: '管理者ではありません。' };
    if (!this.state || this.state.winner) return { ok: false, error: '対戦中ではありません。' };
    const p = this.seatToPlayer[seat];
    if (p === undefined) return { ok: false, error: '席が見つかりません。' };
    if (this.state.players[p].isBot) return { ok: false, error: 'すでにBotです。' };
    const s = structuredClone(this.state);
    s.players[p].isBot = true;
    this.state = s;
    this.feed.push(`${dispName(s, p)} をBotに替えました`);
    this.seq++;
    this.changed();
    return { ok: true };
  }

  private newGame(): Result {
    const missing = this.slots.findIndex((s) => !s.config.isBot && s.token === null);
    if (missing >= 0) return { ok: false, error: `席${missing + 1}にまだだれも参加していません。` };
    const seats = this.slots.map((s) => ({ ...s.config, name: s.claimedName ?? s.config.name }));
    const errors = validateSeats(seats);
    if (errors.length) return { ok: false, error: errors.join(' ') };
    this.board = getMap(this.mapId).board;
    this.state = (this.deps.createGame ?? createGame)(this.board, seats, this.deps.rng);
    // createGame の並べ方: 逃走者が0、追跡者は席の順に1から
    let next = 1;
    this.seatToPlayer = seats.map((s) => (s.role === 'fugitive' ? 0 : next++));
    this.feed = ['ゲーム開始! 逃走者から動きます。'];
    this.resultShown = false;
    this.gen++;
    this.seq++;
    this.changed();
    return { ok: true };
  }

  // ---------------------------------------------------------------- 手

  /** 人間の手。結果の理由は、秘密に依存しないものだけ */
  submitMove(token: string | undefined, req: Partial<MoveRequest>): MoveResult {
    const seat = this.seatOf(token);
    if (seat === null) return 'bad-token';
    const g = this.state;
    if (!g || g.winner) return 'not-playing';
    const player = this.seatToPlayer[seat];
    if (g.turn !== player || g.players[player].isBot) return 'not-your-turn';
    if (req.seq !== this.seq) return 'stale';
    const mv = parseMove(req);
    if (!mv || !isLegal(g, this.board, mv)) return 'illegal';
    this.commit(mv);
    return 'ok';
  }

  /** botDriver 用: いまBotの手番なら、その局面(完全な状態。外へは出さないこと) */
  botTurn(): { gen: number; seq: number; state: GameState; board: Board } | null {
    const g = this.state;
    if (!g || g.winner || !g.players[g.turn].isBot) return null;
    return { gen: this.gen, seq: this.seq, state: g, board: this.board };
  }

  /** botDriver 用: Botの手を指す。局面が変わっていたら(古いタイマー)何もしない */
  applyBotMove(gen: number, seq: number, mv: Move): boolean {
    if (gen !== this.gen || seq !== this.seq || !this.botTurn() || !isLegal(this.state!, this.board, mv)) return false;
    this.commit(mv);
    return true;
  }

  /** botDriver 用: 勝敗が決まって、結果画面をまだ出していないなら、そのゲームの番号 */
  resultPending(): number | null {
    return this.state?.winner && !this.resultShown ? this.gen : null;
  }

  /** botDriver 用: 結果画面を出す段階に進める */
  showResult(gen: number): void {
    if (gen !== this.gen || this.resultPending() === null) return;
    this.resultShown = true;
    this.changed();
  }

  /** 手を適用して、行動ログに公開してよい文を足す(ui/app.ts の commit と同じ文) */
  private commit(mv: Move): void {
    const g = this.state!;
    const who = g.turn;
    const ng = applyMove(g, this.board, mv);
    const revealed = ng.log.length > g.log.length && ng.log[ng.log.length - 1].revealedPos !== null;
    const text = describeMove(this.board, g, who, mv.mode, mv.to, revealed);
    if (mv.double) this.feed.push(`R${g.round} 逃走者 ${dispName(g, who)}: 2×カードを使用! 続けて2回動きます`);
    this.feed.push(`R${g.round} ${text}`);
    for (const ps of ng.passed.slice(g.passed.length)) this.feed.push(`R${ps.round} 追跡者${ps.player} ${dispName(ng, ps.player)}: 動けないのでパス`);
    if (ng.winner) this.feed.push(`終了: ${esc(ng.winReason)}`); // 理由には名前が入るのでエスケープする
    this.state = ng;
    this.seq++;
    this.changed();
  }

  private changed(): void {
    this.deps.onChange?.();
  }
}

/** 外から届いた手を、正しい形の Move にする(形が違えば null) */
function parseMove(req: Partial<MoveRequest>): Move | null {
  if (!Number.isInteger(req.to) || !TICKET_KINDS.includes(req.mode as Move['mode'])) return null;
  if (req.double !== undefined && typeof req.double !== 'boolean') return null;
  const mv: Move = { to: req.to as number, mode: req.mode as Move['mode'] };
  if (req.double) mv.double = true;
  return mv;
}
