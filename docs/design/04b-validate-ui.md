# 詳細設計 04b: 確認結果・変数の候補・その場の評価を画面に繋ぐ／変数リストのパネル（段階4b）

上位設計 `spec.md` §6（警告の一覧）・§6.3（入力欄）・§7（関数の引数の試験値）・§8（変数リストと確認）の詳細。
使う部品: `src/validate/`（04a の公開 API）、`src/editor/`（02c の store・受け口）、`src/engineAdapter/`（プリセットのキー）。

---

## 1. 範囲

| 作ったもの | 内容 |
|---|---|
| 確認の接続 `src/editor/validation.ts` | 文書の版・変数リスト・アイコン辞書・プリセットのキー・関数の引数の試験値が変わるたびに、待ち時間（250ms）をはさんで `analyzeDocument` を作り直し、store に入れる。入力欄の補助（その場の評価・入力途中の確認・変数の候補）を差し込む |
| 警告の一覧 `IssueList.tsx` | エラー / 警告 / 情報の件数と絞り込み、文字・選択中の要素での絞り込み、同じコードのまとめ（畳む）、押すと要素・欄・JSON のキー・値の中の位置へ移動、欄の高さの切り替え、変数リストが無い旨 |
| 入力欄 `params/` | 欄ごとの確認のメッセージ（入力途中は `validateAttr`、確定後は文書全体の結果）、値の中の位置の表示、JSON のキーの指摘、その場の評価、変数の候補（`CandidatePicker`）、変数リストのパネルからの挿入 |
| 変数リストのパネル `VariablePanel.tsx` | 左の欄のタブ（`LeftPane.tsx`: 要素 / 変数リスト）。ツリー表示（型と値）、値の一時的な書き換えと元に戻す、JSON で保存、パスのコピー・挿入、検索、アイコン辞書の件数とキー、関数の引数の試験値 |
| 関数の引数の試験値 `FuncArgSamples.tsx` | 関数ごとの `$引数`（`funcIndex.externalArgs`）と試験値（変数リストのパス）。独立した部品（段階5の関数のタブで使う） |
| 不具合の修正 | `src/model/funcs.ts` の `$引数` の数え方（§7）、定義表の `visibility`（§7） |

範囲外: 関数のタブ（段階5）。試験値はエンジンの描画（プレビュー）には渡らない（§8）。

## 2. ファイル

```
src/editor/
├─ validation.ts        確認の実行役（ValidationRunner / startValidation）、Issue → EditorIssue、評価の表示の形、
│                       入力欄の補助（createFieldAssistProvider）、関数の引数の一覧（listFuncArgInfo）
├─ issueView.ts         警告の一覧の計算（件数・絞り込み・コードでのまとめ・値の中の位置の分割）
├─ candidateInsert.ts   候補の絞り込み・カーソルの語・書式に合わせた挿入
├─ drawParamsEdit.ts    変数リストのツリー（子の一覧・パス・値の書き換え）
├─ issues.ts            （変更）EditorIssue に info・key・range、FieldAssist に issues・candidates など
├─ store.ts             （追加）analysis・funcArgSamples・setAnalysis・editDrawParams・revertDrawParams・setFuncArgSample、
│                       focusOn の key・range、LoadedJson.original
└─ validation.test.ts   §10
src/components/
├─ LeftPane.tsx         左の欄のタブ（要素ツリー / 変数リスト）
├─ VariablePanel.tsx    変数リストのパネル
├─ FuncArgSamples.tsx   関数の引数の試験値
├─ resourceActions.ts   変数リスト・アイコン辞書の読み込み・外す・保存（メニューとパネルで共通）
├─ IssueList.tsx        （作り直し）警告の一覧
├─ MenuBar.tsx          （変更）resourceActions を使う、変数リストを外す、書き換え中の印
├─ Editor.tsx           （追加）startValidation とプリセットのキー、左の欄を LeftPane に
└─ params/
   ├─ useFieldAssist.tsx  入力欄の補助を使う仕組み（入力途中の値・候補・選択中の入力欄）
   ├─ CandidatePicker.tsx 変数の候補の一覧
   ├─ activeField.ts      選択中の入力欄の受け口（変数リストのパネルから挿入）
   ├─ inputs.tsx          （変更）入力途中の値とカーソルの口（DraftHooks）、FieldNotes・IssueNote・EvaluationNote・RangeMark
   ├─ AttrField.tsx       （変更）useFieldAssist を使う、「変数」ボタン
   ├─ JsonAttrEditor.tsx  （変更）キーの指摘、genfunc-params のキーの評価と候補
   └─ ParamPanel.tsx      （変更）補助の渡し方、移動のキー・位置、関数定義の試験値
scripts/e2e/validate-ui.mjs  画面の確認（§9）
```

## 3. 確認の接続（`validation.ts`）

### 3.1 実行役 `ValidationRunner`

- `startValidation(store)` で store を購読する（`Editor.tsx` の effect。戻り値の `stop()` で止める）。
- 確認の入力の組 `Inputs = { doc, version(doc.version), drawParams.value, iconList.value, funcArgSamples, presetKeys }` を、前に確認したときの組と**参照の一致**で比べる。違えば `VALIDATE_DELAY_MS`（250ms）後に `runNow()`。待っている間に変わればやり直し（最後の変更から 250ms）。選択・開閉などでは確認しない。
- `runNow()`: `analyzeDocument(doc, { drawParams, iconList, presetKeys, funcArgSamples })` → `store.setAnalysis(analysis, issues.map(toEditorIssue))` → `store.setFieldAssist(provider)`。例外はお知らせ（エラー）にして結果を空にする。
- プリセットのキー: `Editor.tsx` で `initEngine()` の後に `getPresetKeys().numIconPresetKeys` を `runner.setPresetKeys` で入れる（それまでは `lcd-numKey` の参照先を確かめない）。
- 解析結果は「入力の組」ごとに1つ持って使い回す（`analysisFor`）。

### 3.2 待ち時間の間の入力欄

入力欄の補助は描画中に呼ばれる。文書の版が進んでいて解析結果が古いとき、`validateAttr` などに古い解析結果を渡すと、関数の中で版の違いを見て**欄ごとに**解析し直してしまう（04a §6 の `getAnalysis`）。そこで補助には `getAnalysis()` を渡し、版が進んでいたら実行役がその版で**1回だけ**解析し直したものを返す（store は書き換えない。描画中に他の部品の状態を変えないため）。待ち時間の後の `runNow()` は同じ組ならその結果を使い回す。

### 3.3 結果の形（`EditorIssue`）

| 項目 | 内容 |
|---|---|
| `level` | `"error" \| "warning" \| "info"`（info を足した） |
| `code` | `ISSUE_CODES` のコード |
| `key` | JSON 属性の中のキー（`colors.topFill` の形） |
| `range` | 値の中の位置 `[開始, 終了)` |

**info の扱い**: 一覧には出す（まとめは重さの順で最後、灰色）。ツリーの印（`countIssuesByElement` の `infos` は印に使わない）・入力欄の枠の色（`has-error` / `has-warning`）には使わない。欄の下・要素全体の指摘では灰色で出す。

### 3.4 入力欄の補助 `createFieldAssistProvider(getAnalysis, options)`

問い合わせ `{ elementId, attr, def?, value, draft? }` に次を返す。

| 返すもの | 作り方 |
|---|---|
| `evaluation` | 値が空でなければ `evaluateAttr(doc, id, attr, value, { analysis })` → `formatEvaluation`（評価できない = `unavailable`、NaN = `error`、`note`・文中アイコンの分割 `iconLines` を写す）。評価しない属性は無し |
| `issues` | `draft` のときだけ `validateAttr(..., value, { analysis })`（入力途中の値の確認） |
| `candidates` | `def` から `candidateFormatFor(def)`。null でなければ `{ format, list() }`。`list()` は開いたときに `listVariableCandidates(drawParams, { format, scopeArgs })` を作る。`scopeArgs` は 04a §7 の 3 のとおり: 定義表の `args` が `containerOnly`（isDraw・visible）で `scopeOf(id).inContainer === false` なら渡さない（`$引数` を出さない）。`notAllowed`・`jsonRef` も渡さない。一覧は「書式 × $引数 の組」ごとに1回だけ作る |

JSON 属性のキー（`attr = "genfunc-params.colors.topFill"`）: genfunc-params だけ補助を返す（data-style は変数を使えないので null）。値全体が `"#{パス}"` なら `resolveDrawParam` の値の要約（未定義なら「省かれ既定値が使われる」を error の色で）、文中の `#{}` は `expandTemplate` の結果。候補は `jsonRef`（`$引数` なし）。キーの値の入力途中の確認はしない（確定後の文書全体の結果だけ）。

## 4. 警告の一覧（`IssueList.tsx`・`issueView.ts`）

- 上の行: 「警告の一覧」、重さごとの件数のボタン（押すとその重さを出す・隠す。既定は全部）、文字の絞り込み（メッセージ・属性名・キー・コード・要素の表示名）、「選択中だけ」、「まとめる」、欄を広げる（`.shell:has(.warnings.expanded)` で下の欄の高さを 110px → 300px）。
- 変数リストが無いとき: 「変数リストが読み込まれていないため、変数に関する確認（変数の有無・値による確認・その場の評価）を行っていません」を出す（spec §8.1）。結果にも info `vars-not-loaded` が入る。
- まとめる（既定）: `groupIssues` で同じ「重さ＋コード」をまとめ、重さの順（エラー → 警告 → 情報）。見出しはコードの短い説明（`ISSUE_CODES[code].label`）と件数とコード。合計が12件以下か、1件だけのまとめは最初から開く。それ以外は畳んで出す（押すと開く）。開いたまとめは100件まで出す。
- まとめない: 200件ずつ出す（「さらに表示」）。
- 行: 重さ・要素の表示名（`treeLabel`。要素ごとに1回だけ作る）・属性名（JSON のキーは `属性 › キー`）・メッセージ。押すと `store.focusOn(elementId, attr, { key, range })`。
- 重さの絞り込み・まとめ・上限で、サンプル最大（trainTypeChange.svg の50件、全16件で約300件）でも描く行は数十に収まる。

## 5. 入力欄

### 5.1 入力途中の値と確認のメッセージ（`useFieldAssist`）

- `CommitInput` / `CommitTextarea` / `ColorInput` に `DraftHooks`（`onDraftChange(text, selStart, selEnd)`・`onSelectionChange`・`onFocusField`・`onKeyDownExtra`・`inputRef`）を足した（確定の仕方は変えない）。
- `useFieldAssist` が入力途中の値 `draft` を持つ。確定した値が変わったら捨てる（描画中に合わせる）。`draft` が確定した値と違う間は「入力途中」。
- 補助には入力途中なら `draft`（`draft: true`）、そうでなければ確定した値を渡す。欄の下には、入力途中なら補助の `issues`（「エラー（入力中）」）、確定後は store の `issues`（文書全体の結果）を出す。
- 欄の枠の色（`has-error` / `has-warning`）も出しているメッセージで決める（info は除く）。
- 値の中の位置（`range`）があれば、メッセージの下に値の前後16文字と該当の部分（`<mark>`。空の範囲は位置の印）を出す（`RangeMark`）。警告の一覧から移動したときは、入力欄のその範囲を選ぶ（`ParamPanel` の focus の処理）。

### 5.2 JSON 属性（data-style / genfunc-params）

- `AttrField` には `key` の無い指摘だけ（`issuesForAttrOnly`）、`JsonAttrEditor` には `key` のある指摘（`keyIssues`）を渡す。
- キーごとの欄があるキー（`renderedKeyPaths`: 定義のキー・入れ子のキー・定義にないキー）はその欄の下に、それ以外（JSON の直接編集のとき・欄の無いキー）は上にまとめて `キー: メッセージ` で出す。入れ子の見出し（例 `colors`）の指摘は見出しに出す。
- 警告の一覧からの移動はキーの欄（`[data-key="属性.キー"]`）までスクロールする。
- genfunc-params のキーの欄は `useFieldAssist`（属性名 `genfunc-params.キー`）でその場の評価と候補を使う。

### 5.3 その場の評価

欄の下に `⇒ 結果`（`EvaluationNote`）。評価できないとき（変数リストが無い・`$引数` の値が分からない）は灰色の斜体で理由。`note`（構文に誤りがあるので読める範囲で評価した、四捨五入、「:」が対になっていない行は描かれない など）を括弧で添える。lcdText の文中アイコンの分割は、文字とアイコンのキーを色分けして行ごとに出す。

### 5.4 変数の候補（`CandidatePicker`・`candidateInsert.ts`）

- 変数が使える欄（補助が `candidates` を返す欄）に「変数」ボタン。押すか欄の中で Ctrl+Space で欄の下に一覧を開く（Esc・× で閉じる。選ぶと閉じる）。
- 絞り込み: 欄の中のカーソルの語（`tokenAtCaret`）か、一覧の上の検索欄の文字。並びは「パスの先頭が一致 → キーの先頭が一致 → 含む」、150件まで。検索欄では ↑↓ と Enter で選べる。
- 項目は `mousedown` を止めて選ぶ（欄から focus を外さない＝入力途中の値を先に確定させない）。
- 挿入（`applyCandidate`）: 選択範囲があればそこを置き換え、無ければ書式ごとの範囲を置き換えて確定し、カーソルを挿入した文字の後ろへ戻す。

| 書式 | 置き換える範囲 | 入る文字 |
|---|---|---|
| 論理式・数式 | カーソルを含む語（区切り = 半角スペース・括弧・`! = < > + - * /`） | パスそのもの（`$引数` も） |
| テンプレート・genfunc-params のキー | カーソルが `#{…` の中ならその参照（`}` まで。閉じていなければカーソルまで）。外なら挿入するだけ | `#{パス}` |
| lcd-arg | `:` の右側。`:` が無ければ値全体で、`パスの最後のキー:パス` を作る | パス |
| lcd-color・変数パス | 値全体 | パス |

### 5.5 選択中の入力欄（`activeField.ts`）

変数の候補がある欄に入ると「選択中の入力欄」に登録する（欄が消えると外す）。変数リストのパネルの「挿入」はその欄の書式に合わせて（`insertTextForPath`）入れる。パネルのボタンも `mousedown` を止める。

## 6. 変数リストのパネル（`VariablePanel.tsx`）・左の欄のタブ

- `LeftPane`: 「要素」「変数リスト」のタブ。変数リストが無いと `!`、書き換え中は `*` を付ける。
- 見出し: 名前と出どころ（サンプル / ファイル / 前回の続き）、書き換え中の印。読み込み… / サンプル / 外す / JSONで保存… / 元に戻す。
- ツリー: `jsonChildren` で子を作る（1段500件まで。開いた所だけ作る）。行はキー・型・値。値（文字・数値・真偽・null）を押すと入力欄になり、Enter（か欄を離れる）で書き換え、Esc でやめる（`parseEditValue`: 元が文字列ならそのまま文字列（`"…"` と書けば JSON）、それ以外は JSON として読み、読めなければ文字列）。行にマウスを乗せると「コピー」「挿入」。書き換えた所（と祖先）は色を付ける。
- 書き換え: `store.editDrawParams(setAtPath(value, keys, v))`。store の `drawParams.value` が新しい値になり、元の値は `drawParams.original` に残る。プレビュー（`usePreview` は `drawParams` の変化で描き直す）と確認（入力の組が変わる）にそのまま反映される。`revertDrawParams()` で元に戻す。一時保存には元の値を保存する（書き換えは一時的）。「JSONで保存…」は書き換えを含む今の値。
- 検索: `listVariableCandidates(value, { format: "any" })`（配列は `[0]` だけ辿る）を `filterCandidates` で絞って一覧で出す。
- アイコン辞書（開閉）: 名前と件数、読み込み / サンプル / 外す、キーの一覧（絞り込み、300件まで）。
- 関数の引数の試験値（開閉）: `FuncArgSamples`（全部の関数）。

## 7. 関数の引数の試験値（`FuncArgSamples.tsx`）と model の修正

- store: `funcArgSamples: FuncArgSamples`（関数名 → 引数名 → パス）、`setFuncArgSample(func, arg, path | null)`（空なら外す）。文書を開き直すと空にする。SVG・一時保存には入れない。確認の入力の組に入るので、変えると確認し直す。
- 一覧: `listFuncArgInfo(analysis)` = `analysis.internal.index.funcs` の `allDefs`（名前ごとの定義）と `externalArgs`（呼び出し側から受け取る `$引数`。中で呼ぶ関数の分も。名前順）、`registered`（funcArea の有無）。
- 部品: `funcName` を渡すとその関数だけ。引数ごとにパスの欄・「変数」（変数リストの全パスの候補）・×、パスの値の要約（`describeSamplePath`）。今は変数リストのパネルと、関数定義（funcDef）を選んだときの入力欄（「関数の引数の試験値」の分類）に置く。
- **model の修正**（04a §11 の申し送り）: `src/model/funcs.ts` の `extractDollarNames` は全属性の値の `$名前` を拾っていた。定義表（`ALL_ATTR_DEFS`）で `args` が `allowed` / `containerOnly` の属性だけを、書式に合わせて読むようにした（`dollarNamesInAttr`）: 論理式・数式は区切りで分けた語、テンプレートは `#{…}` の中、lcd-arg は `:` の右側、lcd-color は値全体。`lcdText="$5"`・`genfunc-params` の `$`・`fill` の `$` は数えない。model は schema にだけ依存する（validate には依存しない）。`funcArgs().external` は「中で宣言していないもの」のままで、中で呼ぶ関数の分は含まない（画面は validate の `externalArgs` を使う）。
- **定義表の修正**: arrange・group・slot の `visibility` から `correctName: "visible"` を外した（表記ゆれではない。`deadReason: "notOutput"` のまま）。説明を「新しい g を作って出力し元の属性を写さないので効かない。表示の条件には visible（言語の切り替えでも評価し直す）か isDraw（描くかどうか）を使う」にした。`docs/manual.md` を作り直した。

## 8. 既知の制限

- 関数の引数の試験値は確認とその場の評価に使う。本体のプレビューには効かない（呼び出し側の `lcd-arg` で決まる）。段階5 で**関数のタブのプレビュー**に使うようにした（05 §5）。
- ~~確定後の欄のメッセージは、待ち時間（250ms）の間は前の確認の結果のまま~~ → 段階6 で、その間は確定した値を確かめた結果を出すようにした（06 §4.6）。
- 変数リストのツリーで書き換えられるのは文字・数値・真偽・null の値。段階6 で配列の要素の追加・削除とキーの追加・削除を足した（06 §4.7。キーの名前の変更は無い）。
- 候補は配列の `[0]` だけを辿る（04a §6）。
- 変数リストのパネルの「挿入」は、最後に入った変数の欄が画面に残っている間だけ使える。

## 9. 確認の方法

- 単体試験（`npm run test`）: §10。
- 画面: `scripts/e2e/validate-ui.mjs`（開発サーバーを起動して `BASE=http://localhost:3125 node scripts/e2e/validate-ui.mjs`。ヘッドレスの Edge）。doorAnim.svg を開くとエラー1件（`url(#backGradient` の閉じ括弧なし）→ 行を押すと要素と fill の欄へ → isDraw に `isStopping ==` で欄にエラー（入力中）と位置、直すと消え評価が出る → 存在しない変数で確定後に var-missing → lcdText の展開結果 → Ctrl+Space の候補が入力中の語で絞られ、選ぶと `#{whole.trainType}` で入る → 変数リストのパネルで値を書き換えると評価とプレビューが変わり、元に戻せる → 外すと変数の確認をしていない旨と info → trainTypeChange.svg でまとめと絞り込み → transfers.svg で関数の引数の試験値が確認の束縛に入る。

## 10. 試験（`src/editor/validation.test.ts`、`src/model/funcs.test.ts` に追加）

| 対象 | 内容 |
|---|---|
| ValidationRunner | 待ち時間の後に store に入る、選択だけでは作り直さない、文書・変数リストの変更で作り直す、変数リストが無いと vars-not-loaded（info）、試験値の束縛、プリセットのキーで ref-num-preset |
| 入力欄の補助 | 真偽・展開後の文字列・配列の件数・文中アイコン、draft のときだけ issues、変数リストが無いときの理由、候補の書式と isDraw の `$引数`（arrange の外では出さない・中では出す）、候補の使い回し、genfunc-params のキー |
| 変換 | toEditorIssue（key・range・code）、formatEvaluation |
| issueView | 件数・重さ・文字・要素・表示名での絞り込み、まとめの順、場所の表示、値の中の位置の分割 |
| candidateInsert | 式・テンプレート（参照の中・外・閉じていない）・lcd-arg（名前を付ける）・色の置き換え、絞り込みの並び |
| drawParamsEdit・store | パス、書き換えが元の値を変えない、子の一覧、入力の読み方、editDrawParams / revertDrawParams / 一時保存は元の値、focusOn の範囲、開き直すと試験値と解析結果が消える |
| サンプル | doorAnim.svg のエラーは ref-url-syntax の1件だけ |
| model | `$引数` を書式に合わせて読む（文字の `$`・genfunc-params・fill・古い lcd-arg を数えない） |

## 11. 次の段階（関数のタブ）が使う部品と受け口

| 部品・受け口 | 使い方 |
|---|---|
| `FuncArgSamples`（`src/components/FuncArgSamples.tsx`） | `<FuncArgSamples funcName="名前" />` を関数のタブの横などに置く（store の funcArgSamples を読み書きする） |
| `listFuncArgInfo(state.analysis)` | 関数ごとの `$引数`・登録の有無・定義の ID（タブの一覧・引数の一覧） |
| `store.setFuncArgSample` / `state.funcArgSamples` | 試験値（確認に自動で渡る） |
| `state.analysis` | 最新の解析結果（`scopeOf(id)` など） |
| `store.focusOn(id, attr, { key, range })` | 関数の中の要素の指摘から移動（タブの切り替えは段階5で focus を見て行う） |
