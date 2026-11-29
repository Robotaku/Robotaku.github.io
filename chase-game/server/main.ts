/**
 * オンライン対戦のサーバーの起動(npm run serve)。
 *
 *   npm run serve                         … この PC だけ(http://localhost:8787/)
 *   npm run serve -- --host 0.0.0.0       … Tailscale の仲間の端末からも参加できる(平文のHTTP)
 *   npm run serve -- --port 9000
 *
 * 表示するのは、参加用のURLと管理用のURL(管理用トークン付き)だけ。ゲームの状態や秘密は決して表示しない。
 * console を使ってよいのは、サーバーの中でこのファイルだけ(テストで見張っている)。
 */
import { randomBytes } from 'node:crypto';
import { hostname, networkInterfaces } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './http';

function arg(name: string, fallback: string): string {
  const argv = process.argv.slice(2);
  const i = argv.indexOf(`--${name}`);
  if (i >= 0 && argv[i + 1]) return argv[i + 1];
  const eq = argv.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : fallback;
}

const port = Number(arg('port', '8787'));
const bindHost = arg('host', '127.0.0.1');
const here = dirname(fileURLToPath(import.meta.url));
const staticRoot = resolve(arg('root', resolve(here, '../play')));

/** 推測できない乱数(ゲームの乱数にも使う) */
const rng = (): number => randomBytes(4).readUInt32BE(0) / 0x1_0000_0000;
const newToken = (): string => randomBytes(18).toString('base64url');

const app = createApp({ staticRoot, rng, newToken });

app.server.listen(port, bindHost, () => {
  const addr = app.server.address();
  const p = typeof addr === 'object' && addr ? addr.port : port;
  const urls = [`http://localhost:${p}/`];
  const local = bindHost === '127.0.0.1' || bindHost === 'localhost' || bindHost === '::1';
  if (!local) {
    // Tailscale のアドレス(100.64.0.0/10)
    for (const list of Object.values(networkInterfaces())) {
      for (const ni of list ?? []) {
        if (ni.family !== 'IPv4' || ni.internal) continue;
        const [a, b] = ni.address.split('.').map(Number);
        if (a === 100 && b >= 64 && b <= 127) urls.push(`http://${ni.address}:${p}/`);
      }
    }
    urls.push(`http://${hostname().toLowerCase()}:${p}/  (MagicDNS の名前。違う場合は Tailscale の管理画面の名前で)`);
  }
  console.log('追跡ゲーム オンライン対戦サーバーを起動しました。');
  console.log('参加用のURL:');
  for (const u of urls) console.log(`  ${u}`);
  if (local) console.log('  (この PC だけで受け付けています。Tailscale の仲間を呼ぶには --host 0.0.0.0 を付けて起動してください)');
  console.log('管理用のURL(この PC の人だけが使うこと。他人に送らない):');
  console.log(`  http://localhost:${p}/?admin=${app.host.adminToken}`);
  console.log('止めるには Ctrl+C');
});

app.server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(`起動できませんでした: ${e.code ?? e.message}`);
  process.exit(1);
});

const stop = () => {
  void app.close().then(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
