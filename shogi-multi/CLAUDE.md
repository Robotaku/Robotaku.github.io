# みつよつ将棋 (shogi-multi)
- 起動: `npm install` → `npm run dev`(ビルド: `npm run build`、型検査: `npm run typecheck`)
- テスト: `npm test`(Vitest)。ルール・Botは `src/game/` の純粋関数で、UIから独立
- ルール: 9×9盤。3人か4人。王・金・銀・歩・飛の5種、持ち駒なし。相手の駒があるマスへ動くと取れる
- 王を取った人が即勝ち。各席50手で終了し、取った駒の点数(飛5・金銀3・歩1・と3)で判定。同点首位は引き分け
- 歩が盤の一番奥に着くと「と」(金と同じ動き)。動けない席は自動パス
- 3人戦は「下」席だけ飛がなく歩5。席は既定でシャッフル
- 設定は localStorage(キー `shogi-multi:settings:v1`)。UI文言は日本語。外部ライブラリは増やさない(Vite/TypeScript/Vitestのみ)
- 調査メモは `notes/` に集約する(設計: `notes/design.md`、調査: `notes/research.md`)
- Haikuに任せてよい: CSS・アニメ・テスト補助・README・調査。ルール判定とBot AIは本体が書く
