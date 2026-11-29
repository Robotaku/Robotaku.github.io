/**
 * エントリポイント。
 *  ・オンライン対戦のサーバー(server/)から配られたページには <meta name="chase-online"> が付いている。
 *    そのときはオンライン対戦の画面(ui/online/onlineApp.ts)を動かす
 *  ・それ以外(GitHub Pages など)は、今までどおり1台の端末を交代で使う画面(ui/app.ts)
 */
import { startApp } from './ui/app';

const el = document.getElementById('app')!;
if (document.querySelector('meta[name="chase-online"]')) {
  void import('./ui/online/onlineApp').then((m) => m.startOnlineApp(el));
} else {
  startApp(el);
}
