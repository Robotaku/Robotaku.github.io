/**
 * 隠し情報(逃走者の位置・チケット・2×の残り・軌跡)が、Botの判断にも画面にも使われていないことの検査。
 *
 * 方法: 逃走者の秘密だけを書き換えた2つの局面(公開情報は同じ)を作り、
 *  ・Botの判断が同じか
 *  ・逃走者本人以外が見る画面のHTMLが、1文字も違わないか
 * を比べる。違いがなければ、秘密は判断にも画面にも使われていない。
 */
/// <reference types="vite/client" />
import { describe, it, expect } from 'vitest';
import { BOARD } from '../src/game/board';
import { MAPS } from '../src/maps';
import { stationLabel } from '../src/ui/format';
import { chooseMove } from '../src/game/bot';
import { applyMove, createGame } from '../src/game/rules';
import { type Rng, mulberry32 } from '../src/game/rng';
import { describeMove } from '../src/ui/app';
import { handoffHtml } from '../src/ui/screens/handoffScreen';
import { playHtml } from '../src/ui/screens/playScreen';
import { nextScroll } from '../src/ui/scroll';
import { ui } from '../src/ui/state';
import type { Board, Difficulty, GameState, SeatConfig } from '../src/game/types';

const seats = (n: number, chaserDiff: Difficulty): SeatConfig[] => [
  { name: 'A', isBot: false, role: 'fugitive', difficulty: 'normal' },
  ...Array.from({ length: n }, (_, i) => ({ name: `C${i + 1}`, isBot: i > 0, role: 'chaser' as const, difficulty: chaserDiff })),
];

/** 逃走者の秘密(位置・チケット・2×・軌跡)だけを、別の値に書き換えた局面 */
function withOtherSecrets(board: Board, g: GameState, rng: Rng): GameState {
  const h = structuredClone(g);
  const taken = new Set(h.players.slice(1).map((p) => p.pos));
  const choices = board.stations.map((s) => s.id).filter((id) => !taken.has(id) && id !== g.players[0].pos);
  h.players[0].pos = choices[Math.floor(rng() * choices.length)];
  h.players[0].tickets = { taxi: Math.floor(rng() * 9), bus: Math.floor(rng() * 9), metro: Math.floor(rng() * 9), black: Math.floor(rng() * 9) };
  h.players[0].doubleCards = Math.floor(rng() * 4);
  h.fugitiveTrail = [h.players[0].pos, h.players[0].pos, h.players[0].pos];
  return h;
}

/** Bot同士で最後まで進め、手を指す前の各局面で cb を呼ぶ(席が人間でもBotの手で進める) */
function walk(board: Board, seed: number, n: number, diff: Difficulty, cb: (g: GameState, rng: Rng) => void): number {
  const rng = mulberry32(seed);
  let g = createGame(board, seats(n, diff), rng);
  let count = 0;
  while (!g.winner && count < 200) {
    cb(g, mulberry32(seed * 31 + count));
    g = applyMove(g, board, chooseMove(g, board, rng));
    count++;
  }
  return count;
}

function resetUi(board: Board): void {
  ui.board = board; // 画面は ui.board のマップで描かれる
  ui.debug = false; // 既定(開発用デバッグ表示はオフ)
  ui.hint = true; // 推理ヒントはオンにして、ヒントからも漏れないことを確かめる
  ui.zoom = 2;
  ui.feed = [];
  ui.showRules = false;
  ui.selected = null;
  ui.doubleArmed = false;
  ui.centerOn = null;
}

for (const map of MAPS) {
  const board = map.board;
  describe(`秘密の検査 [${board.title}]`, () => {
    describe('Botの判断は、逃走者の秘密に依存しない', () => {
      it('追跡者の判断(かんたん・ふつう・つよい)は、秘密を書き換えても全局面で同じ', () => {
        let decisions = 0;
        for (const diff of ['easy', 'normal', 'hard'] as Difficulty[]) {
          for (let seed = 1; seed <= 14; seed++) {
            walk(board, seed * 17, 1 + (seed % 4), diff, (g, rng) => {
              if (g.players[g.turn].role !== 'chaser') return;
              const h = withOtherSecrets(board, g, rng);
              expect(chooseMove(h, board, mulberry32(seed + decisions))).toEqual(chooseMove(g, board, mulberry32(seed + decisions)));
              decisions++;
            });
          }
        }
        expect(decisions).toBeGreaterThan(400);
      });
    });

    describe('逃走者本人以外の画面は、秘密に依存しない', () => {
      it('Botの手番・人間の追跡者の手番(推理ヒントあり)・中継画面のHTMLが、秘密を書き換えても完全に同じ', () => {
        let compared = 0;
        for (const diff of ['normal', 'hard'] as Difficulty[]) {
          for (let seed = 1; seed <= 8; seed++) {
            walk(board, seed * 23, 1 + (seed % 4), diff, (g, rng) => {
              const h = withOtherSecrets(board, g, rng);
              const cur = g.players[g.turn];

              // 1) Botの手番(考え中)の公開画面
              resetUi(board);
              ui.thinking = true;
              ui.holder = null;
              ui.game = g;
              const botViewA = playHtml();
              ui.game = h;
              const botViewB = playHtml();
              expect(botViewB).toBe(botViewA);

              // 2) 人間の追跡者の手番の画面(推理ヒントつき)
              if (cur.role === 'chaser') {
                const ga = structuredClone(g);
                const gb = structuredClone(h);
                ga.players[g.turn].isBot = false;
                gb.players[g.turn].isBot = false;
                resetUi(board);
                ui.thinking = false;
                ui.holder = g.turn;
                ui.game = ga;
                const a = playHtml();
                ui.game = gb;
                expect(playHtml()).toBe(a);
              }

              // 3) 端末の受け渡し画面(盤面を一切含まない)
              resetUi(board);
              ui.game = g;
              const handA = handoffHtml();
              ui.game = h;
              expect(handoffHtml()).toBe(handA);
              expect(handA).not.toContain('<svg');
              compared++;
            });
          }
        }
        expect(compared).toBeGreaterThan(200);
      });

      it('(検査の有効性)逃走者本人の画面は、秘密が違えばHTMLも違う(=このテストは違いを検出できる)', () => {
        let differs = 0;
        walk(board, 5, 3, 'normal', (g, rng) => {
          if (g.players[g.turn].role !== 'fugitive') return;
          const ga = structuredClone(g);
          const gb = withOtherSecrets(board, g, rng);
          ga.players[0].isBot = false;
          gb.players[0].isBot = false;
          resetUi(board);
          ui.thinking = false;
          ui.holder = g.turn; // 逃走者本人が端末を持っている
          ui.game = ga;
          const a = playHtml();
          ui.game = gb;
          const b = playHtml();
          if (a !== b) differs++;
          expect(a).toContain('現在地: ' + stationLabel(board, g.players[0].pos)); // 本人には位置が見える(地名のあるマップでは地名で)
        });
        expect(differs).toBeGreaterThan(3);
      });

      it('デバッグ表示がオフなら、逃走者の位置を示す印(DEBUG)は画面に出ない', () => {
        walk(board, 7, 2, 'normal', (g) => {
          resetUi(board);
          ui.thinking = true;
          ui.game = g;
          const html = playHtml();
          expect(html).not.toContain('debug-token');
          expect(html).not.toContain('fugitive-token');
          expect(html).not.toContain('現在地');
        });
      });
    });

    describe('行動ログの文章は、公開されていない位置を含まない', () => {
      it('逃走者の移動は、位置が公開される手数以外では、地点の名前も番号も含まない', () => {
        const g = createGame(board, seats(2, 'normal'), mulberry32(1));
        for (const st of board.stations) {
          const label = stationLabel(board, st.id);
          expect(describeMove(board, g, 0, 'taxi', st.id, false), label).not.toContain(label);
          expect(describeMove(board, g, 0, 'black', st.id, false), label).not.toContain(label);
        }
        if (!board.stations.some((st) => st.name)) expect(describeMove(board, g, 0, 'taxi', 13, false)).not.toMatch(/駅\d/);
        const to = board.stations[3].id;
        expect(describeMove(board, g, 0, 'taxi', to, true)).toContain(stationLabel(board, to)); // 公開手数なら位置が出る
      });
    });


  });
}

describe('コードに秘密へ触れる経路が増えていないか(見張り)', () => {
  // ソースをそのまま文字列で読む(Node用の型に頼らない)
  const sources = import.meta.glob('../src/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const entries = Object.entries(sources);

  it('追跡者Botと推理のコードは、逃走者の秘密(players[0]・軌跡)を参照しない', () => {
    const targets = entries.filter(([path]) => /\/game\/(chaserBot|inference|distance|botUtil)\.ts$/.test(path));
    expect(targets).toHaveLength(4); // 対象ファイルが見つかっていること
    for (const [path, raw] of targets) {
      const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''); // コメントは除く
      expect(code, path).not.toMatch(/players\[0\]/);
      expect(code, path).not.toMatch(/fugitiveTrail/);
    }
  });

  it('画面のコードは、端末に何も保存しない(localStorage・Cookieなど)', () => {
    const ui = entries.filter(([path]) => path.includes('/ui/'));
    expect(ui.length).toBeGreaterThan(8);
    for (const [path, raw] of ui) expect(raw, path).not.toMatch(/localStorage|sessionStorage|document\.cookie|indexedDB/);
  });

  it('console への出力は、デバッグ表示がオンのときの1か所だけ', () => {
    const hits = entries.flatMap(([path, raw]) => raw.split('\n').filter((l) => /console\./.test(l)).map((l) => `${path}: ${l.trim()}`));
    expect(hits).toHaveLength(1);
    expect(hits[0]).toContain('ui.debug');
  });
});

describe('盤面のスクロール位置から、逃走者の位置が分からない', () => {
  const size = { scrollWidth: 2000, scrollHeight: 1400, clientWidth: 354, clientHeight: 496 };

  it('逃走者本人の画面から公開画面へ切り替わるとき、直前のスクロール位置(=逃走者の駅の周り)を引き継がず、常に盤面中央になる', () => {
    const results = new Set<string>();
    for (const st of BOARD.stations) {
      // 逃走者がこの駅にいて、本人の画面はその駅を中心にスクロールしてあった、という状況
      const keep = { left: (st.x / 1000) * size.scrollWidth - size.clientWidth / 2, top: (st.y / 700) * size.scrollHeight - size.clientHeight / 2 };
      results.add(JSON.stringify(nextScroll({ ...size, centerOn: null, leavingPrivate: true, keep })));
    }
    expect(results.size).toBe(1); // どの駅にいても同じ結果(=位置に依存しない)
    expect(JSON.parse([...results][0])).toEqual({ left: (size.scrollWidth - size.clientWidth) / 2, top: (size.scrollHeight - size.clientHeight) / 2 });
  });
  it('公開画面どうしの切り替えでは、スクロール位置を引き継ぐ(操作の連続性)', () => {
    expect(nextScroll({ ...size, centerOn: null, leavingPrivate: false, keep: { left: 123, top: 45 } })).toEqual({ left: 123, top: 45 });
    expect(nextScroll({ ...size, centerOn: null, leavingPrivate: false, keep: null })).toBeNull();
  });
  it('手番になった本人には、自分の駅を中心に表示する', () => {
    const st = BOARD.stations.find((x) => x.id === 23)!;
    const r = nextScroll({ ...size, centerOn: { x: st.x, y: st.y }, leavingPrivate: false, keep: { left: 0, top: 0 } })!;
    expect(r.left + size.clientWidth / 2).toBeCloseTo((st.x / 1000) * size.scrollWidth, 5);
    expect(r.top + size.clientHeight / 2).toBeCloseTo((st.y / 700) * size.scrollHeight, 5);
  });
});
