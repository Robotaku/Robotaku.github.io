import { it } from 'vitest';

const env = ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env) ?? {};
import { chooseMove } from '../src/game/bot';
import { applyMove, createGame } from '../src/game/rules';
import { defaultSettings } from '../src/game/settings';

// 席の公平性を測る手動シミュレーション: SIM=1 npx vitest run tests/sim.test.ts
it.skipIf(!env.SIM)('席ごとの勝率', () => {
  const N = Number(env.SIM_N ?? 100);
  for (const level of ['easy', 'normal'] as const)
    for (const count of [3, 4] as const) {
      const wins = [0, 0, 0, 0];
      let draws = 0, king = 0, moves = 0;
      for (let g = 0; g < N; g++) {
        let s = createGame({ ...defaultSettings(), count, shuffle: false });
        while (!s.finished) s = applyMove(s, chooseMove(s, level));
        moves += s.moves;
        if (s.reason === 'king') king++;
        if (s.winners.length === 1) wins[s.winners[0]]++; else draws++;
      }
      console.log(`${level} ${count}人 N=${N} 席別勝(下左上右)=${wins} 引分=${draws} 王取り終了=${king} 平均手数=${(moves / N).toFixed(0)}`);
    }
}, 600000);
