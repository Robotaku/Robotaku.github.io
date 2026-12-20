# 新しいゲーム(枠のみ・準備中)

新しいブラウザゲームを追加するための「枠」です。ゲーム本体はまだ実装されていません。
ゲーム名・フォルダ名は仮のもので、本体を作るときに決め直してください。

## 現在できていること

- Vite + TypeScript + Vitest の開発環境(他のゲームと同じ構成)
- 「準備中」を表示するだけの画面(`src/main.ts`, `src/style.css`)
- ハブページ(ルートの `index.html`)に「準備中」のカードを掲載

## 本体を実装するときにやること

1. ゲーム名とフォルダ名を決め、`new-game/` をリネームする(`package.json` の name、`index.html` の title も)。
2. ルール(`src/game/`)・画面(`src/ui/` など)・テスト(`tests/`)を実装する。参考: [`../dots-and-boxes`](../dots-and-boxes/README.md)、[`../reversi`](../reversi/README.md)。
3. ハブページ(ルート `index.html`)のカードのリンク先・説明・「準備中」表記と、ルート `README.md` の一覧・構成図を更新する。
4. この README を、ゲームの遊び方・公開URL・開発手順の内容に書き換える。
5. `npm run build` で `play/` に公開用ファイルを出力し、`play/` もコミットする(GitHub Pages は `play/` を配信する)。

## 開発

```bash
cd new-game
npm install
npm run dev      # 開発サーバー
npm test         # テスト(Vitest。テストがなくても成功する設定)
npm run build    # 型検査のうえ、公開用ビルドを play/ に出力
```

- `play/` はビルド結果なので直接編集しません。
- `play/index.html` を `file://` で直接開くと動かないことがあります。サーバー経由で開いてください。
