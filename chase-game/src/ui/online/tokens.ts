/**
 * オンライン対戦のトークンの置き場所(URL)の読み書き。DOMに触れない純粋な関数。
 *
 *  ・参加用トークン … URLの「#t=…」。再読み込みしても同じ席に戻れる。# 以降はサーバーにも、
 *    ほかのサイトへのリンク先(Referer)にも送られない
 *  ・管理用トークン … サーバーが表示する「?admin=…」で受け取り、すぐ URL から消して「#a=…」に移す
 *    (?付きのURLは履歴や画面共有に残りやすいので)
 *
 * 端末には何も保存しない(トークンは URL にだけある)。
 */

export interface Tokens {
  /** 参加用トークン(席に参加していなければ null) */
  seat: string | null;
  /** 管理用トークン(ホストでなければ null) */
  admin: string | null;
}

/** トークンとして受け付ける形(サーバーは base64url で作る) */
const TOKEN_RE = /^[A-Za-z0-9_-]{4,128}$/;
const valid = (s: string | null | undefined): string | null => (s && TOKEN_RE.test(s) ? s : null);

/** location.hash(「#t=…&a=…」)からトークンを読む。形の違うものは無視する */
export function parseFragment(hash: string): Tokens {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  return { seat: valid(p.get('t')), admin: valid(p.get('a')) };
}

/** トークンを location.hash の形にする(どちらもなければ空文字) */
export function buildFragment(t: Tokens): string {
  const p = new URLSearchParams();
  if (t.seat) p.set('t', t.seat);
  if (t.admin) p.set('a', t.admin);
  const s = p.toString();
  return s ? `#${s}` : '';
}

/** location.search から管理用トークン(?admin=)を取り出し、それを除いた search を返す */
export function takeAdminQuery(search: string): { admin: string | null; search: string } {
  const p = new URLSearchParams(search.replace(/^\?/, ''));
  const admin = valid(p.get('admin'));
  p.delete('admin');
  const rest = p.toString();
  return { admin, search: rest ? `?${rest}` : '' };
}

/** 起動時の URL からトークンを読み、書き換えた後の URL(search + hash)も返す */
export function tokensFromUrl(search: string, hash: string): { tokens: Tokens; search: string; hash: string } {
  const q = takeAdminQuery(search);
  const f = parseFragment(hash);
  const tokens: Tokens = { seat: f.seat, admin: q.admin ?? f.admin };
  return { tokens, search: q.search, hash: buildFragment(tokens) };
}
