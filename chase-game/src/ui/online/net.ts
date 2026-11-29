/**
 * オンライン対戦の通信(サーバーとのやり取りだけ。画面は onlineApp.ts)。
 *
 *  ・受信: EventSource(/api/events?t=)で、状態が変わるたびに ServerView を受け取る
 *  ・予備: EventSource が使えない・何度もつながらないときは、/api/view を 1.5 秒ごとに取りに行く
 *  ・スマホは裏に回ると接続を切られるので、表に戻ったとき(visibilitychange / pageshow)に取り直す
 *  ・送信: fetch の POST(JSON)
 *
 * 受け取ったデータは表示に渡すだけで、どこにも出力・保存しない。
 */
import type { ServerView } from '../../../server/core/protocol';

export const POLL_MS = 1500;
/** 続けてこの回数つながらなかったら、EventSource をやめて取りに行く方式に切り替える */
const MAX_SSE_ERRORS = 3;

export interface NetHandlers {
  /** 新しいデータが届いた */
  onView: (v: ServerView) => void;
  /** つながっているか(false のあいだ、再接続中の表示を出す) */
  onStatus: (online: boolean) => void;
}

export interface PostResult {
  status: number;
  body: Record<string, unknown> | null;
}

export class Net {
  private es: EventSource | null = null;
  private pollTimer: number | undefined;
  private errors = 0;
  private polling = false;
  private online = true;
  private stopped = false;

  constructor(
    private token: string | null,
    private readonly h: NetHandlers,
  ) {}

  start(): void {
    this.stopped = false;
    const onShow = () => {
      if (document.visibilityState !== 'visible' || this.stopped) return;
      void this.refresh();
      // 裏にいるあいだに閉じられていたら、つなぎ直す
      if (!this.polling && (!this.es || this.es.readyState === 2)) this.openStream();
    };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('pageshow', onShow);
    window.addEventListener('online', onShow);
    this.connect();
  }

  /** 見るためのトークンが変わった(参加した・取り消された)ので、つなぎ直す */
  setToken(token: string | null): void {
    if (token === this.token) return;
    this.token = token;
    this.closeStream();
    this.errors = 0;
    this.connect();
  }

  private query(): string {
    return this.token ? `?t=${encodeURIComponent(this.token)}` : '';
  }

  private connect(): void {
    if (this.polling || typeof EventSource === 'undefined') this.startPolling();
    else this.openStream();
  }

  private openStream(): void {
    this.closeStream();
    const es = new EventSource(`api/events${this.query()}`);
    this.es = es;
    es.onmessage = (e: MessageEvent<string>) => {
      if (this.es !== es) return;
      this.errors = 0;
      this.setOnline(true);
      this.deliver(e.data);
    };
    es.onerror = () => {
      if (this.es !== es) return;
      this.setOnline(false);
      this.errors++;
      // 閉じられた(サーバーが止まった等)か、何度も失敗したら、取りに行く方式に切り替える
      if (es.readyState === 2 || this.errors >= MAX_SSE_ERRORS) {
        this.closeStream();
        this.startPolling();
      }
    };
  }

  private closeStream(): void {
    if (this.es) {
      this.es.onmessage = null;
      this.es.onerror = null;
      this.es.close();
    }
    this.es = null;
  }

  private startPolling(): void {
    this.polling = true;
    window.clearInterval(this.pollTimer);
    void this.refresh();
    this.pollTimer = window.setInterval(() => void this.refresh(), POLL_MS);
  }

  private deliver(text: string): void {
    let v: ServerView;
    try {
      v = JSON.parse(text) as ServerView;
    } catch {
      return;
    }
    if (v && v.v === 1) this.h.onView(v);
  }

  private setOnline(on: boolean): void {
    if (on === this.online) return;
    this.online = on;
    this.h.onStatus(on);
  }

  /** いまのデータを1回取りに行く */
  async refresh(): Promise<void> {
    const tok = this.token;
    try {
      const res = await fetch(`api/view${this.query()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const text = await res.text();
      if (this.polling) this.setOnline(true);
      // 取りに行っているあいだにトークンが変わった(参加した等)なら、古いトークンで見たデータは捨てる
      if (tok !== this.token) return;
      this.deliver(text);
    } catch {
      if (this.polling || !this.es || this.es.readyState !== 1) this.setOnline(false);
    }
  }

  /** JSON を POST する。通信できなかったら status 0 */
  async post(path: string, body: unknown): Promise<PostResult> {
    try {
      const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' });
      let parsed: Record<string, unknown> | null = null;
      if (res.status !== 204) {
        try {
          parsed = (await res.json()) as Record<string, unknown>;
        } catch {
          parsed = null;
        }
      }
      return { status: res.status, body: parsed };
    } catch {
      return { status: 0, body: null };
    }
  }
}
