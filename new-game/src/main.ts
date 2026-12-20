// TODO: ゲーム本体はここから実装する(ルールは src/game/、画面は src/ui/ に分けると見通しがよい)。
// 他のゲーム(../dots-and-boxes, ../reversi)の構成を参考にできる。
const root = document.getElementById('app') as HTMLElement;

const main = document.createElement('main');
main.className = 'screen';
const h1 = document.createElement('h1');
h1.textContent = '新しいゲーム';
const p = document.createElement('p');
p.textContent = '準備中です。';
const back = document.createElement('a');
back.textContent = 'ハブページへ戻る';
back.setAttribute('href', '../../');
main.append(h1, p, back);
root.append(main);
