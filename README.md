# svgTempleteEditor

LCD再現アプリ（trainLCD）の描画機構（Drawer）が読む**テンプレートSVG**を、GUIで作成・編集するエディタ。
Next.js 15（App Router）+ TypeScript。サーバー側の処理は持たず、すべてブラウザ内で動く。保存するのはテンプレートSVGそのもの。

## 起動

```bash
npm install
npm run dev        # http://localhost:3000（マニュアルは /manual）
```

## コマンド

| コマンド | 内容 |
|---|---|
| `npm run dev` | 開発サーバー（前に `gen:presets`・`gen:manual` が自動で走る） |
| `npm run build` / `npm run start` | 本番ビルド / 起動（ビルドの前にも同じ生成が走る） |
| `npm run test` | 単体試験（vitest） |
| `npm run lint` | リント |
| `npm run gen:manual` | 定義表（`src/schema/`）と確認のコード（`src/validate/codes.ts`）から `docs/manual.md` の生成部分を作り直し、`/manual` ページ用の写し `src/generated/manualText.ts` を書く |
| `npm run gen:presets` | `public/iconPresets/manifest.json` を作る |

画面の確認スクリプト（ヘッドレス Edge）は `scripts/e2e/`（開発サーバーを起動して `BASE=http://localhost:3000 node scripts/e2e/kinds.mjs` など）。
2つ目の開発サーバーを動かすときは `SVGTE_DIST_DIR=.next-e2e npx next dev -p 3127` のように出力先を分ける（`.next` を共有しない）。

## フォルダ構成

```
app/                 画面（/ がエディタ、/manual がマニュアル）
src/
├─ schema/           パラメータ定義表（全要素・全属性。入力欄・確認・マニュアルの共通の元）
├─ model/            SVG文書の読み書き・編集操作・取り消し
├─ validate/         変数・式・配置の確認
├─ engineAdapter/    描画機構の呼び出し（エンジンに触れるのはここだけ）
├─ editor/           画面の状態とロジック（React 非依存）
├─ components/       ツリー・キャンバス・入力欄・マニュアルの表示
└─ generated/        生成物（manualText.ts）
public/
├─ engine/           描画機構のコピー（流用元 public/Drawer/src）
├─ iconPresets/ fonts/ samples/
docs/
├─ manual.md         利用者向けマニュアル
├─ design/           詳細設計（段階ごと）
└─ survey/           流用元のコード調査（要素・属性の根拠）
scripts/             生成スクリプトと画面の確認スクリプト
```

## 文書

- [docs/manual.md](docs/manual.md) — 利用者向けマニュアル（操作方法・全要素・全パラメータ）。アプリのメニュー「マニュアル」からも読める
- [spec.md](spec.md) — 仕様書（上位設計）
- [docs/design/](docs/design/) — 詳細設計（01〜07）
- [docs/survey/](docs/survey/) — 流用元の調査結果
- [CLAUDE.md](CLAUDE.md) — 開発の決まり

## 流用元との関係

- 流用元: `C:\document\dev\trainLCD_claude\trainLCD_claude`（コミット `0b6c669` 時点）。**流用元は編集しない**（読み取り専用）。
- `public/engine/` は流用元 `public/Drawer/src` のコピー、`public/iconPresets/`・`public/fonts/`・`public/samples/` も流用元から写したもの。
- 保存したSVGは流用元の `public/Drawer/pageInput/<表示タイプ>/header/headerSVG.svg`・`body/<ページ名>` に置いて使う（詳しくはマニュアルの「本体のLCDアプリへ持っていく」）。

### エンジンの更新手順

流用元の描画機構が新しくなったら:

1. 流用元の `public/Drawer/src` の中身で `public/engine/` を置き換える（`generators/` `main/` `objects/` `utility/` の構成を保つ）。`CHANGES.md` は残す。
2. `public/engine/CHANGES.md` の冒頭のコミットとコピー日を書き換える。エディタの都合で直した箇所があった場合は、その差分を新しいコピーにも当て直し、「変更一覧」を更新する（直す場合は日付・ファイル・差分・理由を記録する）。
3. 読み込むスクリプトの一覧・順序が変わっていないか、流用元の `public/display.html` と `src/engineAdapter/engineScripts.ts` を見比べる。
4. 要素・属性の仕様が変わっていれば `docs/survey/` と `src/schema/` の定義表を直し、`npm run gen:manual` でマニュアルを作り直す。
5. `npm run test`（`src/validate/engineParity.test.ts` などのエンジンとの一致の試験を含む）と、サンプルのプレビューを確かめる。
