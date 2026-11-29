/**
 * サーバーのコード(server/)の見張り。秘密が漏れる経路(ログ・保存)や、テストで再現できない依存が増えていないか。
 */
/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

const sources = import.meta.glob('../server/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const entries = Object.entries(sources);
const strip = (raw: string) => raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''); // コメントは除く

describe('サーバーのコードの見張り', () => {
  it('console を使うのは server/main.ts だけ(ゲームの状態をログに出さない)', () => {
    expect(entries.length).toBeGreaterThan(6);
    for (const [path, raw] of entries) {
      if (path.endsWith('/server/main.ts')) continue;
      expect(strip(raw), path).not.toMatch(/console\./);
    }
    // main.ts も、ゲームの状態やデータを表示しない
    const main = strip(entries.find(([p]) => p.endsWith('/server/main.ts'))![1]);
    expect(main).not.toMatch(/viewFor|state|players|fugitiveTrail|JSON\.stringify/);
  });

  it('端末やディスクに何も保存しない(保存の仕組みを使わない)', () => {
    for (const [path, raw] of entries) {
      expect(strip(raw), path).not.toMatch(/localStorage|sessionStorage|document\.cookie|indexedDB|Set-Cookie|writeFile|appendFile|createWriteStream/i);
    }
  });

  it('server/core は Node に依存せず、乱数・時計・タイマーを自分で使わない(外から渡す)', () => {
    const core = entries.filter(([p]) => p.includes('/server/core/'));
    expect(core.length).toBe(4);
    for (const [path, raw] of core) {
      const code = strip(raw);
      expect(code, path).not.toMatch(/from 'node:|require\(|process\.|Buffer|Date\.now|new Date|Math\.random|performance\./);
      expect(code, path).not.toMatch(/(?<![.\w])(setTimeout|setInterval|clearTimeout)\(/);
    }
  });

  it('送るデータ(viewFor の中身)を組み立てるのは views.ts だけ', () => {
    for (const [path, raw] of entries) {
      if (path.endsWith('/core/views.ts')) continue;
      const code = strip(raw);
      expect(code, path).not.toMatch(/publicState\(/);
      expect(code, path).not.toMatch(/secret\s*:/);
    }
  });
});
