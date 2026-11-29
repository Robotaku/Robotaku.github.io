/**
 * オンライン対戦(1台のPCがゲームを1つ持ち、各自の端末から参加する)の通信の型。JSONでやり取りする。
 *
 *   サーバー → 端末 : ServerView(SSE の data、または GET /api/view の本文)
 *   端末 → サーバー : ClaimRequest / MoveRequest / 管理用の AdminRequest
 *
 * 隠し情報: ServerView は views.ts だけが作る。逃走者の秘密(位置・チケット・2×の残り)は
 * 逃走者本人の席にだけ `secret` として入り、軌跡を含む完全な状態 `final` は勝敗が決まってから入る。
 * それ以外の席・未参加の人には、publicState() を通した状態しか届かない。
 *
 * 端末側で画面の PlayView(src/ui/view.ts)に変換できる形にしてある(項目名を合わせている)。
 * この層は Node にも DOM にも依存しない(src/ui/view.ts は画面の状態を読み込むので、ここからは読まない)。
 */
import type { Difficulty, GameState, Move, Role, SeatConfig, TicketKind, Tickets } from '../../src/game/types';

/** 通信の形の版。形を変えたら上げる */
export const PROTOCOL_VERSION = 1;

/** 逃走者本人にだけ見せる秘密(src/ui/view.ts の FugitiveSecret と同じ形) */
export interface FugitiveSecret {
  pos: number;
  tickets: Tickets;
  doubleCards: number;
}

/**
 * 進行の段階。
 *  lobby   … 席を選んでいる(ゲームはまだない)
 *  playing … 対戦中。勝敗が決まった直後もしばらく playing のまま(最後の手を盤面で見せる間)
 *  ended   … 結果画面を出す段階(勝敗が決まってから約1秒後)
 */
export type Phase = 'lobby' | 'playing' | 'ended';

/** 席1つの公開情報。name は利用者の入力なので、HTMLに入れる前に必ずエスケープすること */
export interface SeatView {
  seat: number;
  role: Role;
  isBot: boolean;
  difficulty: Difficulty;
  name: string;
  /** 人間の席に、だれかが参加済みか */
  claimed: boolean;
  /** その席の端末がいまつながっているか */
  connected: boolean;
  /** 対戦中の、この席のプレイヤー番号(pub.players の添字。逃走者は0)。対戦前は null */
  player: number | null;
}

/** 見ている人 */
export interface Viewer {
  /** 参加している席(未参加・管理者だけなら null) */
  seat: number | null;
  /** 対戦中のプレイヤー番号(対戦前・未参加なら null) */
  player: number | null;
  /** 管理用トークンで見ているか */
  admin: boolean;
}

/** 公開してよい付帯情報(席・行動ログ・番号)。秘密は入れない */
export interface PublicMeta {
  mapId: string;
  phase: Phase;
  /** 状態が変わるたびに増える番号。手を送るときに添えて、古い画面からの操作をはじく */
  seq: number;
  seats: SeatView[];
  /** 行動ログ(公開してよい文だけ。HTMLとして表示してよいようにエスケープ済み) */
  feed: string[];
}

/** 対戦中の画面のデータ(PlayView のうち、サーバーが決める部分) */
export interface GameView {
  /** publicState() を通した状態(逃走者本人にも同じものを送る) */
  pub: GameState;
  /** 見ている人が、いま手を選べるか */
  myTurn: boolean;
  /** 指せる手(myTurn のときだけ。それ以外は空) */
  moves: Move[];
  /** 2×カードを使えるか(逃走者本人だけ true になりうる) */
  canDouble: boolean;
  /** 2×カードの2手目を待っているか(公開情報) */
  pendingDouble: boolean;
  /** 手番の人の表示名(dispName の形式。エスケープ済み) */
  turnName: string;
  /** 見ている人以外の番なら、手番のプレイヤー番号。自分の番なら null */
  waitingFor: number | null;
  /** Botの手番か(勝敗が決まったら false) */
  thinking: boolean;
  /** 逃走者本人の席にだけ入る(他の席では、このキー自体がない) */
  secret?: FugitiveSecret;
  /** 勝敗が決まってからだけ入る、軌跡を含む完全な状態 */
  final?: GameState;
}

/** サーバーから端末へ送るデータ全体 */
export interface ServerView {
  v: typeof PROTOCOL_VERSION;
  phase: Phase;
  mapId: string;
  seq: number;
  seats: SeatView[];
  you: Viewer;
  feed: string[];
  /** 対戦中・対戦後だけ。ロビーでは null */
  game: GameView | null;
}

// ---------------------------------------------------------------- 端末 → サーバー

/** POST /api/claim: 席に参加する。返事は ClaimResponse */
export interface ClaimRequest { seat: number; name: string }
export interface ClaimResponse { token: string; seat: number }

/** POST /api/move: 手を送る。2×カードは double: true を付けた1手目と、続く2手目を別々に送る */
export interface MoveRequest { token: string; to: number; mode: TicketKind; double?: boolean; seq: number }

/**
 * 手を送った結果。秘密に依存する詳しい理由は返さない。
 *  ok            … 受け付けた
 *  bad-token     … トークンが無効
 *  not-playing   … 対戦中ではない(終了後を含む)
 *  not-your-turn … その席の番ではない(Botになった席を含む)
 *  stale         … seq が古い(画面が最新ではない)
 *  illegal       … その手は指せない
 */
export type MoveResult = 'ok' | 'bad-token' | 'not-playing' | 'not-your-turn' | 'stale' | 'illegal';

/** 管理操作の結果。error は秘密を含まない、管理者向けの短い文 */
export type AdminResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** POST /api/admin/setup */
export interface SetupRequest { token: string; mapId?: string; seats?: SeatConfig[] }
/** POST /api/admin/{start,reset,again} */
export interface AdminRequest { token: string }
/** POST /api/admin/{release,reissue,botify} */
export interface AdminSeatRequest { token: string; seat: number }
