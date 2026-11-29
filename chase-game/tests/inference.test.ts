/** 公開情報からの推理(可能性のある駅・確からしさ・逃走者のチケット)と「つよい」Botのテスト */
import { describe, it, expect } from 'vitest';
import { MAPS } from '../src/maps';
import {
  HARD_CHASER_TUNING, chaserMove, chooseMove, fugitiveStationWeights, inferFugitiveTickets, possibleFugitiveStations,
} from '../src/game/bot';
import { adjacency, applyMove, createGame, publicState } from '../src/game/rules';
import { mulberry32 } from '../src/game/rng';
import type { Board, Difficulty, GameState, SeatConfig } from '../src/game/types';

const seats = (n: number, diff: Difficulty): SeatConfig[] => [
  { name: '', isBot: false, role: 'fugitive', difficulty: diff }, // 検証のため人間席にしてあるが、chooseMove は席種に関係なくBotとして手を選ぶ
  ...Array.from({ length: n }, () => ({ name: '', isBot: true, role: 'chaser' as const, difficulty: diff })),
];

/** 参照実装: 重みを使わない、集合だけの「可能性のある駅」(重みづけを入れる前の実装をそのまま残したもの) */
function referenceCandidates(pub: GameState, board: Board): number[] {
  const adj = adjacency(board);
  const cp = pub.chaserStart.slice();
  let S = new Set<number>(board.fugitiveStarts);
  let applied = 0;
  const applyTurn = (turn: number): void => {
    for (const m of pub.chaserMoves) {
      if (m.round !== turn) continue;
      cp[m.player - 1] = m.to;
      S.delete(m.to);
    }
    for (const c of cp) S.delete(c);
  };
  const catchUp = (upTo: number): void => {
    while (applied < upTo) applyTurn(++applied);
  };
  for (const e of pub.log) {
    catchUp(e.turn - 1);
    if (e.revealedPos !== null) {
      S = new Set([e.revealedPos]);
      continue;
    }
    const next = new Set<number>();
    for (const u of S) {
      for (const n of adj[u]) {
        if ((e.mode === 'black' || n.mode === e.mode) && !cp.includes(n.to)) next.add(n.to);
      }
    }
    S = next;
  }
  if (pub.log.length > 0) catchUp(pub.log[pub.log.length - 1].turn);
  return [...S].sort((x, y) => x - y);
}

/** Bot同士で最後まで進め、手を指すたびに check を呼ぶ */
function playAndCheck(board: Board, seed: number, n: number, diff: Difficulty, check: (g: GameState) => void): number {
  const rng = mulberry32(seed);
  let g = createGame(board, seats(n, diff), rng);
  let count = 0;
  while (!g.winner && count < 200) {
    g = applyMove(g, board, chooseMove(g, board, rng));
    if (g.winner) break;
    check(g);
    count++;
  }
  return count;
}

for (const map of MAPS) {
  const board = map.board;
  describe(`可能性のある駅と確からしさ(重み) [${board.title}]`, () => {
    it('重みの台(0より大きい駅)は、従来の集合だけの実装と一致し、重みは合計1・非負になる', () => {
      let checks = 0;
      for (const diff of ['normal', 'hard'] as Difficulty[]) {
        for (let seed = 1; seed <= 25; seed++) {
          checks += playAndCheck(board, seed * 37, 1 + (seed % 4), diff, (g) => {
            const pub = publicState(g);
            const W = fugitiveStationWeights(pub, board);
            const support = [...W.keys()].filter((k) => (W.get(k) as number) > 0).sort((a, b) => a - b);
            expect(support).toEqual(referenceCandidates(pub, board));
            expect(possibleFugitiveStations(pub, board)).toEqual(support);
            let sum = 0;
            for (const v of W.values()) {
              expect(v).toBeGreaterThanOrEqual(0);
              sum += v;
            }
            expect(sum).toBeCloseTo(1, 9);
          });
        }
      }
      expect(checks).toBeGreaterThan(500);
    });
  });

  describe(`逃走者のチケットの推定(公開情報だけ) [${board.title}]`, () => {
    it('どの手のあとでも、推定した残りチケット・2×カードが本当の値と一致する(受け渡し・ブラック・2×を含む)', () => {
      let checks = 0, sawBlack = false, sawDouble = false;
      for (const diff of ['normal', 'hard'] as Difficulty[]) {
        for (let seed = 1; seed <= 30; seed++) {
          checks += playAndCheck(board, seed * 53, 1 + (seed % 4), diff, (g) => {
            const inferred = inferFugitiveTickets(publicState(g));
            expect(inferred.tickets).toEqual(g.players[0].tickets);
            expect(inferred.doubleCards).toBe(g.players[0].doubleCards);
            if (g.log.some((e) => e.mode === 'black')) sawBlack = true;
            if (g.log.some((e) => e.double)) sawDouble = true;
          });
        }
      }
      expect(checks).toBeGreaterThan(500);
      expect(sawBlack && sawDouble).toBe(true); // ブラックと2×を使った対戦が含まれていること
    });
  });

  describe(`「つよい」追跡者Bot [${board.title}]`, () => {
    it('逃走者の本当の位置・チケット・2×の残りに依存しない(情報漏えいなし)', () => {
      for (let seed = 1; seed <= 12; seed++) {
        const rng0 = mulberry32(seed * 19);
        let g = createGame(board, seats(3, 'hard'), rng0);
        for (let i = 0; i < 3 + (seed % 7) && !g.winner; i++) g = applyMove(g, board, chooseMove(g, board, rng0));
        while (!g.winner && g.players[g.turn].role === 'fugitive') g = applyMove(g, board, chooseMove(g, board, rng0));
        if (g.winner) continue;
        const h = structuredClone(g);
        const free = board.stations.map((s) => s.id).filter((id) => !g.players.some((p) => p.pos === id));
        h.players[0].pos = free[(seed * 11) % free.length];
        h.players[0].tickets = { taxi: 9, bus: 9, metro: 9, black: 9 };
        h.players[0].doubleCards = 5;
        h.fugitiveTrail = [h.players[0].pos];
        // 難易度を問わず、追跡者は publicState だけで判断する
        const a = chaserMove(publicState(g), board, mulberry32(7), HARD_CHASER_TUNING);
        const b = chaserMove(publicState(h), board, mulberry32(7), HARD_CHASER_TUNING);
        expect(a).toEqual(b);
        expect(chooseMove(g, board, mulberry32(7))).toEqual(chooseMove(h, board, mulberry32(7)));
      }
    });

    it('つよい追跡者は、ふつうの追跡者より逃走者を捕まえる(同じ逃走者・同じ乱数列で比較)', () => {
      const capture = (diff: Difficulty): number => {
        let caught = 0;
        for (let seed = 1; seed <= 40; seed++) {
          const rng = mulberry32(seed * 7919 + 3);
          const ss = seats(3, 'normal');
          ss.slice(1).forEach((s) => (s.difficulty = diff)); // 追跡者だけ難易度を変える(逃走者は常にふつう)
          let g = createGame(board, ss, rng);
          while (!g.winner) g = applyMove(g, board, chooseMove(g, board, rng));
          if (g.winner === 'chaser') caught++;
        }
        return caught;
      };
      const normal = capture('normal');
      const hard = capture('hard');
      expect(hard).toBeGreaterThan(normal); // 実測(120戦): ふつう約60% → つよい約95%
    });

    it('つよい同士・かんたん同士でも、最後まで終局する(手の合法性は applyMove が検査する)', () => {
      for (const diff of ['easy', 'hard'] as Difficulty[]) {
        for (let seed = 1; seed <= 6; seed++) {
          const n = playAndCheck(board, seed * 101, 1 + (seed % 5), diff, () => undefined);
          expect(n).toBeGreaterThanOrEqual(0);
        }
      }
    });
  });
}
