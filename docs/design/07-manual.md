# 詳細設計 07: マニュアルの仕上げ（段階7）

上位設計 `spec.md` §11（マニュアル）の詳細。

---

## 1. 範囲

| 作ったもの | 内容 |
|---|---|
| 手書きの章 | `docs/manual.md` の生成部分の外に、目次・はじめに・画面の構成・基本の流れ・要素ツリー・キャンバス・入力欄・変数リストと確認・関数・固定画像と下絵・乗算影とグラデーション・保存と一時保存・本体のLCDアプリへ持っていく・既知の制限 |
| 生成部分の改善 | 種類の一覧（各節へのリンク）、説明の中の `<image>` などがタグとして消えないよう `<` を逃がす、確認のコードの一覧（2つ目の生成部分） |
| 定義表の校閲 | 記述例・説明の誤りを `src/schema/` で直した（§5） |
| `/manual` ページ | manual.md をアプリの中で読む（左に目次、右に本文） |
| リンク | メニューの「マニュアル」、入力欄の「?」の「マニュアルで見る」と種類の説明（その種類の節へ） |

## 2. manual.md の構成

```
# svgTempleteEditor マニュアル
## 目次 … ## 既知の制限                     手書き（目印の外）
   └ ### 確認のコードの一覧 の中に
     <!-- BEGIN GENERATED: issues … --> 〜 <!-- END GENERATED: issues -->   codes.ts から生成
<!-- BEGIN GENERATED: schema … -->
## パラメータ（定義表から生成）                src/schema/ から生成
<!-- END GENERATED: schema -->
```

- 手書きの章は画面の文言（`src/components/`）に合わせて書いた。推測の機能は書かない。
- 生成部分は2つ。`mergeManual`（schema。目印が無ければ末尾に足す）と `mergeGeneratedBlock`（issues。目印が無ければ何もしない）が目印の間だけを置き換えるので、再生成で手書きの章は消えない。

## 3. 生成の流れ（`npm run gen:manual`）

`scripts/generateManual.mjs` が vite の `runnerImport` で TypeScript を読み、

1. `src/schema/manual.ts` の `mergeManual` で schema の生成部分を差し込む
2. `src/validate/manualIssues.ts` の `generateIssuesChapter` を `mergeGeneratedBlock` で issues の目印の間に差し込む
3. `docs/manual.md` を書く（変化が無ければ書かない）
4. 内容を `src/generated/manualText.ts`（`export const MANUAL_MARKDOWN`）に写す（変化が無ければ書かない）

`package.json` の `predev`・`prebuild` で `gen:presets` の後に実行する。`manualText.ts` は生成物だがリポジトリに入れる（型検査・試験を生成前でも通すため）。

## 4. 表示（`/manual`）とアンカー

- `app/manual/page.tsx`（サーバー部品・静的）が `renderManual(MANUAL_MARKDOWN)`（`src/components/manual/renderManual.ts`）で HTML にする。ブラウザでは Markdown を解釈しない。依存は `marked`（1つ。依存なし。GFM の表・コード）。
- 見出しの id は **GitHub と同じ規則**（`src/schema/manualSlug.ts` の `githubSlug` / `createSlugger`。小文字にし、文字・数字・`_`・空白・`-` 以外を消し、空白を `-`、重複に `-1`）。これで manual.md の中の目次のリンク（`#…`）が GitHub でも `/manual` でも同じに効く。
- 種類の節の見出しは `kindHeading(kind)` で決め、生成（`manual.ts`）とリンク（`manualKindHref(kind)` = `/manual#…`）で共有する。
- 横の目次は h2・h3。種類（h4）は本文の「種類の一覧」の表から辿る。
- エディタからは別のタブで開く（`target="_blank"`。編集中の状態を保つ）。`ParamPanel` が `manualHref` を `AttrField` に渡し、「?」の中に出す。

## 5. 定義表で直した説明（校閲）

| ファイル | 内容 |
|---|---|
| `kinds.ts` | group の記述例（svg 直下で `$引数` を使っていた → 変数に）、group の説明（lcd-color は中の図形の fill に、shadowId は中の static に伝わり、textBox には効かない）、arrange の記述例（読めない data-style・無い変数）、funcCall の記述例（slot の中でしか効かない lcd-arg・slotPoint を外した）、generate の記述例（`carLabels`） |
| `genfunc.ts` | train の記述例と carLabels の注意（cars を 10 以外にするなら同じ数の carLabels）、合成の説明を平易に |
| `attrs/common.ts` | lcd-minComRatio・lcd-fitX・lcd-fitDir・lcd-noFilter の説明、lcd-color の注意（group の色は textBox の文字に効かない） |
| `attrs/text.ts` | textBox の lcd-flex の注意、data-style の注意（lcd-color 付きで data-style が無いと例外） |
| `dataStyle.ts` | textAnchor（textLine では効かない） |
| `formats.ts` | テンプレートの展開は描画ごとに1回 |

根拠は `docs/survey/` と `public/engine/` のコード。

## 6. 試験

| ファイル | 内容 |
|---|---|
| `src/schema/manual.test.ts`（追加） | ファイルの manual.md に全属性名・全種類の見出し・data-style の全キー・genfunc の全引数（入れ子を含む）が現れる（受入試験 10）、全種類に記述例、`mergeGeneratedBlock`、確認のコードの表が最新で全コードが載る、`manualText.ts` が manual.md と同じ |
| `src/components/manual/renderManual.test.ts`（新規） | アンカーの規則（全角の括弧・中黒・重複）、見出しの id が重ならない、manual.md の中の `#…` のリンクがすべて見出しを指す、種類の節へのリンク、表・コード・`<br>`・`&lt;image&gt;` |

画面: 開発サーバー（別の出力先 `SVGTE_DIST_DIR`）とヘッドレス Edge で `/manual` を開き、目次・表・本文の目次のリンク・種類の節へのアンカー・エディタのメニューと「?」のリンクを確かめた。

## 7. 既知の制限・申し送り

- `/manual` はビルド時の内容。開発中に manual.md を手で直したら `npm run gen:manual` で写しを更新する（試験が気づく）。
- 入力欄からのリンクは種類の節まで（属性の行には飛ばない）。
- 校閲で残した疑問（確認機能への追加の案: lcd-color あり・data-style なしの textBox の例外、slot を arrange に入れたときの lcd-minComRatio、書式の説明に残る専門用語、image の節に `<image>` に当てはまらない形の属性の行が並ぶ）は次の機会に。
