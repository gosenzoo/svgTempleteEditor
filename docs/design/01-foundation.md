# 詳細設計 01: 土台とプレビュー（段階1）

上位設計 `spec.md` §2・§3・§12（段階1）の詳細。根拠は `docs/survey/A-drawer-core.md` §10、`D-generators-templates.md` §3。

---

## 1. 技術と版

| 項目 | 版 | 備考 |
|---|---|---|
| Next.js | 15.5.x（App Router） | `spec.md` §2 の指定。流用元の `package.json` は現在 `next ^16.2.3` だが、仕様書に合わせて 15 にした |
| React / React DOM | 18.3.1 | 流用元と同じ |
| TypeScript | 5.x | `strict`。`@/*` → プロジェクトルート |
| ESLint | 9（flat config）+ `eslint-config-next` 15 | `npm run lint` は `eslint .`（`next lint` は 15.5 で非推奨のため使わない）。`public/` は対象外 |
| 単体試験 | Vitest 5 + jsdom | `npm run test` = `vitest run`。対象は `src/**/*.test.ts` と `scripts/**/*.test.mjs` |

サーバー側の処理は持たない（API ルートなし）。ページは静的に生成され、描画はすべてブラウザで行う。

## 2. フォルダ構成

```
svgTempleteEditor/
├─ spec.md / CLAUDE.md
├─ package.json / tsconfig.json / next.config.mjs / eslint.config.mjs / vitest.config.mts
├─ docs/
│   ├─ design/01-foundation.md     この文書
│   └─ survey/                     流用元の調査結果
├─ scripts/
│   └─ generatePresetManifest.mjs  public/iconPresets/manifest.json を作る（predev / prebuild で自動実行）
├─ public/
│   ├─ engine/                     流用元 public/Drawer/src のコピー（構造そのまま。CHANGES.md に記録）
│   │   ├─ generators/ main/ objects/ utility/
│   │   └─ CHANGES.md
│   ├─ iconPresets/                N_*.svg（10件）/ I_*.svg（12件）/ manifest.json（生成物）
│   ├─ fonts/                      OverusedGrotesk-SemiBold.woff2
│   └─ samples/
│       ├─ tokyu/{header,body}/*.svg
│       ├─ JR_central/{header,body}/*.svg
│       └─ drawParams.json / iconList.json / numIconPresetKeys.json / pageNameList.json
├─ app/
│   ├─ layout.tsx / page.tsx / globals.css
└─ src/
    ├─ engineAdapter/              描画機構の呼び出し（React / Next.js に依存しない）
    ├─ components/                 画面の部品（段階1: 骨組みと仮のプレビュー画面）
    ├─ schema/  model/  validate/  段階2以降（いまは .gitkeep のみ）
```

- コピー元: 流用元コミット `0b6c669` の作業ツリー。`public/Drawer/src` は `git status` で変更がないことを確認し、`diff -r` で一致を確かめた。
- `samples/JR_central/` は流用元で**未追跡**（コミットに含まれない）の `public/Drawer/pageInput/JR_central/` からのコピー。png（`JRC_lcd.png`）は除いた。
- `iconPresets/` は `N_*` と `I_*` の svg だけ。`O_*.png`（参考画像）は除いた。

## 3. エンジンの読み込み方式

### 3.1 方式

エンジンのファイル（23個）は ES モジュールではなく、グローバルに `class` を宣言する classic script である。これを**書き換えずに**、流用元 `display.html:37-60` と同じ順序で `<script>` 要素として動的に挿入する。

1. `ENGINE_SCRIPTS`（`src/engineAdapter/engineScripts.ts`）の順に `<script src="/engine/…" async=false>` をまとめて `document.head` に挿入する。
   - 動的に挿入したスクリプトは既定では到着順に実行されるが、`async=false` にすると**挿入順に実行**される（ダウンロードは並行）。
   - すべての `onload` を待つ。1つでも `onerror` ならエラー（どのファイルかを列挙）。
2. 最後に小さなインラインスクリプト `window.__svgteEngine = { Drawer: Drawer, LcdAnimator: LcdAnimator };` を実行する。
   - classic script の `class` 宣言はグローバルの字句スコープに入り、`window` のプロパティにはならない。バンドルされた TS 側からは参照しにくいので、classic script からの参照で `window` に移す。
3. `window.lcdAnimator = new LcdAnimator()`（`LcdPartsObj.js:96-98` が直接参照する）。
4. フォントの読み込みとプリセットの読み込みを並行して行い、両方の完了を待つ。

### 3.2 この方式にした理由

| 案 | 採否 | 理由 |
|---|---|---|
| `<script>` の動的挿入（採用） | ○ | エンジンを1文字も変えずに使える（移植性の決まり 1）。本体（display.html）と同じ実行環境になる |
| `import` してバンドル | × | `export` の追加などエンジンの書き換えが必要。グローバル参照（`window.lcdAnimator`、クラス同士の参照）も壊れる |
| `layout.tsx` に `<script>` を並べる / `next/script` | × | Next.js に依存し、engineAdapter を純粋な TS にできない。読み込み完了の検出も分散する |
| `iframe` で display.html 相当を開く | × | 出力 DOM を親ページで扱えない（段階3の重ね表示・選択枠に不向き） |

### 3.3 二重読み込みの防止

`class` 宣言のスクリプトは2回実行すると「既に宣言済み」で失敗する。React の StrictMode（開発時に effect が2回走る）やホットリロード（モジュールの作り直し）でも1回だけ読み込むよう、結果（`window.__svgteEngine`）と読み込み中の Promise（`window.__svgteEngineLoading`）を `window` に置く。読み込みに失敗した場合、一部のスクリプトが実行済みだとやり直しはできないので、ページの再読み込みが必要。

### 3.4 フォント

流用元と同じ指定（Google Fonts の `BIZ UDGothic` 400/700 と `M PLUS 1` 100〜900、ローカルの `Overused Grotesk` 600）を、engineAdapter がページに入れる。

- `TextDrawer` は canvas で文字幅を測るので、描く前にフォントの読み込みを終える必要がある。
- CSS で宣言しただけのフォントは使われるまで読み込まれず、`document.fonts.ready` だけでは待てない。そこで `<link>` の読み込みを待ってから、`document.fonts.load()` で各フォントを明示的に読み込み、最後に `document.fonts.ready` を待つ。
- 上限 8 秒で打ち切り、警告を出して描画を続ける（オフラインで Google Fonts が来ない場合も編集は続けられる）。
- **文字を指定して読み込む**（受入試験の不具合2で追加）: Google Fonts の日本語フォントは `unicode-range` で細かいサブセットに分かれており、文字を指定しない `document.fonts.load('400 16px "BIZ UDGothic"')` は日本語の部分を読み込まない。`TextDrawer.measureCapHeightRatio` は日本語なら「寺」、ほかは「H」を canvas に描いて文字の大きさの基準を測るため、最初の描画が代わりのフォントで測られ、font-size と x がずれていた。そこで `document.fonts.load(指定, PRELOAD_TEXT)` とし、`PRELOAD_TEXT`（`engineScripts.ts`）に「寺」「H」と、英数字・かな・駅名に多い漢字を入れる。
- **後から読み込まれたフォントで描き直す**: `PRELOAD_TEXT` に無い文字のサブセットは、描画（canvas の測定）がきっかけで後から読み込まれる。`createBrowserEnv` の `onFontsLoaded` が `document.fonts` の `loadingdone` を見て、新しく `loaded` になったフォントがあれば知らせる（1つのフォントで知らせるのは1回だけ = 描き直しは有限回で止まる）。アダプターの `onFontsChanged(listener)` は初期化の後の知らせだけを呼び出し側へ渡し、`usePreview` が描き直す（02c §4.3）。`TextDrawer` の測定のキャッシュ（`capRatioCache`）は `Drawer.load()` のたびに `new TextDrawer` で作り直されるので、描き直せば古い測定値は残らない（エンジンは変えない）。

### 3.5 プリセット

`spec.md` §3 に従い、`public/iconPresets/` の全件を起動時に読み込む。ブラウザはフォルダを列挙できないので、`scripts/generatePresetManifest.mjs` が `manifest.json`（`{ numIconPresets: ["N_…"], iconPresets: ["I_…"] }`）を作る。`npm run dev` / `npm run build` の前に自動実行される（`predev` / `prebuild`）。手動では `npm run gen:presets`。

- `N_*` → `numIconPresets`（numbering 用、`NumIconDrawer`）、`I_*` → `iconPresets`（文中アイコン用、`IconDrawer`）。キーは拡張子なしのファイル名。
- 読めないファイルは警告して飛ばす（流用元 `loadIconPresets` と同じ扱い）。`manifest.json` 自体が読めなければ初期化エラー。

## 4. engineAdapter の API（`src/engineAdapter/`）

### 4.1 ファイル

| ファイル | 内容 |
|---|---|
| `index.ts` | 入口。ページで1つのアダプター（ブラウザ用）を共有し、下記の関数を公開する |
| `adapter.ts` | `createEngineAdapter(env)`。手順・引数の組み立て・例外の捕捉 |
| `browserEnv.ts` | `createBrowserEnv(options)`。スクリプト・フォント・プリセットのブラウザでの読み込み |
| `engineScripts.ts` | 読み込み順、フォントの指定、既定の viewBox |
| `svgText.ts` | `parseSvgText(text)`。SVG 文字列の解析（`<parsererror>` の検出） |
| `types.ts` | 公開型とエンジンの最小限の型 |

環境依存の処理を `EngineEnv` として外から渡す形にしたのは、単体試験で偽のエンジンに差し替えるため（jsdom には canvas がなく、本物のエンジンは動かない）。

### 4.2 公開関数

```ts
// 初期化（何度呼んでも1回。失敗したら次の呼び出しでやり直す）
initEngine(options?: BrowserEnvOptions): Promise<EngineResult<object>>
isEngineReady(): boolean

// 描画（未初期化なら先に初期化する）
renderPreview(input: RenderPreviewInput): Promise<EngineResult<RenderPreviewOutput>>

// 直前に描いた結果の言語切替（visible の再評価とアニメーション。isDraw は再評価されない）
changeLang(langId: number, options?: { transTime?: number; gapTime?: number }): EngineResult<object>

// 読み込んだプリセットのキー（段階4の lcd-numKey の確認で使う予定）
getPresetKeys(): { numIconPresetKeys: string[]; iconPresetKeys: string[] } | null

// 初期化の後に新しいフォント（日本語のサブセットなど）が読み込まれたら呼ぶ。戻り値は購読の解除（§3.4）
onFontsChanged(listener: () => void): () => void

// 試験・別アプリ用
createEngineAdapter(env: EngineEnv): EngineAdapter
createBrowserEnv(options?: BrowserEnvOptions): EngineEnv
parseSvgText(text: string): { ok: true; svg: Element } | { ok: false; message: string }
```

```ts
type EngineResult<T> = ({ ok: true } & T) | { ok: false; error: EngineError };
interface EngineError { stage: "init" | "parse" | "load" | "draw" | "langChange" | "state"; message: string; cause?: unknown }

interface RenderPreviewInput {
    templateSvgText: string;        // 編集中のSVG
    overlaySvgText?: string;        // 重ねるSVG（任意）
    templateRole?: "header" | "body"; // 既定 "header"
    drawParams: Record<string, unknown>;
    iconList: Record<string, unknown>;
    debug?: boolean;                // setDebug
    langId?: number;                // drawParams.langId の上書き
    bodyPageName?: string;          // ボディ枠のページ名（既定 "previewBody.svg"）
}
interface RenderPreviewOutput { fragment: DocumentFragment; viewBox: string }

interface BrowserEnvOptions { engineBaseUrl?: string; presetBaseUrl?: string; fontBaseUrl?: string; fontTimeoutMs?: number }
```

### 4.3 renderPreview の処理

1. `initEngine()` の結果を待つ。失敗ならそのエラーを返す。
2. `templateSvgText`（と `overlaySvgText`）を**毎回** `DOMParser` で解析し直す。`load()` が要素を書き換える（funcDef の削除、funcCall の展開、`url(./defs.svg#id)` の置換）ため。解析できなければ `parse` エラー。
3. ヘッダー枠・ボディ枠への割り当て（エンジンの出力はボディ → ヘッダーの順に重なり、ヘッダーが上）:

   | 重ねるSVG | templateRole | ヘッダー枠 | ボディ枠 |
   |---|---|---|---|
   | なし | どちらでも | 編集中 | なし（空の Map） |
   | あり | `"body"` | 重ねるSVG | 編集中 |
   | あり | `"header"`（既定） | 編集中 | 重ねるSVG |

4. `drawParams` を `structuredClone` で複製する（`langChange` が `drawParams.langId` を書き換えるため、呼び出し側の値を守る）。ボディがあるときは `page = bodyPageName` を設定し、`bodySVGMap` にその名前で入れる。`langId` が指定されていれば上書き。
5. `Drawer` は1つを使い回す（`draw()` が前回の生成部品のタイマーを後始末するため）。`setDebug(debug)` → `load(drawParams, iconList, numIconPresets, iconPresets, headerSVG, bodySVGMap)` → `draw(drawParams)`。例外はそれぞれ `load` / `draw` エラーとして返す。
6. `viewBox` はヘッダー枠に渡したSVGの値（無ければ `0 0 1920 1080`）。出力の断片には viewBox が無いので、表示先の `<svg>` に設定する。

**表示側の注意**: 返した断片は**複製せずに**表示先へ入れる。`changeLang` のアニメーションはエンジンが保持している出力要素そのものに掛かる。断片は一度入れると空になるので、同じ断片を2回入れない（`PreviewCanvas` で対策済み）。

## 5. 仮の画面（`app/`、`src/components/`）

> 段階2c でエディタ画面に置き換えた（`PreviewWorkbench.tsx` は削除。02c §2）。以下は段階1時点の記録。

| ファイル | 内容 |
|---|---|
| `app/page.tsx` | `PreviewWorkbench` を表示するだけ |
| `src/components/EditorShell.tsx` | 画面の骨組み（`spec.md` §6）。メニュー / 要素ツリー / キャンバス / パラメータ / 警告 の5領域を CSS grid で配置。段階2以降は各領域に部品を差し込む |
| `src/components/PreviewCanvas.tsx` | 表示先の `<svg>`。断片を `replaceChildren` で入れる（React の管理外の子要素） |
| `src/components/PreviewWorkbench.tsx` | 段階1の仮画面。テンプレートの選択、重ねるSVG、言語（0〜4）、デバッグ枠。状態と結果を下の領域に表示 |
| `src/components/sampleCatalog.ts` | サンプル16件（tokyu / JR_central × ヘッダー1 + ボディ7）の一覧 |

- 言語の変更は描き直さず `changeLang` を呼ぶ。テンプレート・重ねるSVG・デバッグ枠の変更では描き直し、そのとき今の言語番号を `langId` で渡す。
- 確認用に URL で状態を指定できる: `/?template=tokyu/body/platform.svg&overlay=tokyu/header/headerSVG.svg&lang=1&debug=1`。下の領域の `data-testid="preview-status"` の `data-state`（`loading` / `ok` / `error`）と `data-testid="element-count"` で結果が分かる。

## 6. 試験

| 試験 | 内容 |
|---|---|
| `src/engineAdapter/adapter.test.ts` | 偽のエンジンで、初期化が1回だけ・失敗時のエラー、ヘッダー枠/ボディ枠の割り当て、毎回新しい要素を渡すこと、drawParams を書き換えないこと、Drawer の使い回し、debug の受け渡し、parse/load/draw の例外をエラーとして返すこと、changeLang の既定値と未描画時のエラー |
| `src/engineAdapter/svgText.test.ts` | 解析の成功・失敗、毎回別の要素ができること |
| `src/engineAdapter/engineScripts.test.ts` | 読み込み一覧が `public/engine` の .js と過不足なく一致、依存の順序 |
| `src/components/sampleCatalog.test.ts` | サンプル16件のファイルが実在する |
| `scripts/generatePresetManifest.test.mjs` | マニフェストの組み立てと、`manifest.json` が実ファイルと一致していること |

本物のエンジンでの描画は jsdom では確かめられない（canvas がない）ので、ヘッドレスブラウザで確認する（段階1では Edge の `--headless --dump-dom` で全16サンプルと重ね表示の `data-state="ok"` を確認した）。

## 7. 後の段階への引き継ぎ

- エンジンに触れるのは `src/engineAdapter/` だけ。描き直しは `renderPreview` を呼ぶだけでよい（編集のたびの待ち時間は呼び出し側で入れる）。
- `Drawer.load` は `console.log(drawParams)`、`NumIconDrawer` は `console.log(numIconPresets)` を出す（エンジンのまま。描くたびにコンソールに出る）。
- 言語切替後に描き直すと、`langId` を渡さない限り `drawParams.langId` の値に戻る。
- `isDraw` は `changeLang` では再評価されない（エンジンの仕様）。言語以外の値を変えたら描き直す。
