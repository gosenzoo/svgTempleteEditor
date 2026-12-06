# 詳細設計 04a: 変数・式・配置の確認（段階4a）

上位設計 `spec.md` §5（値の書式6分類）・§6.3（候補とその場の評価）・§7（関数）・§8（変数リストと確認）の詳細。
根拠は `docs/survey/A §3・§5`、`B §0・§2・§4`、`C §0・§2・§8`、`D §1.3・§2.9`。食い違いは `public/engine/` のコードで確かめた。

コードは `src/validate/`（React / Next.js に依存しない純粋な TS。DOM は文書モデル `src/model` を通して読むだけ）。
エンジンは**読むだけで、実行時には呼ばない**。エンジンと同じ結果になることは、試験の中でだけエンジンのファイルを `vm` で読み込んで突き合わせて確かめる（§9）。依存パッケージの追加はない。画面にはまだ繋いでいない（§7 が繋ぎ方）。

---

## 1. ファイル

| ファイル | 内容 |
|---|---|
| `types.ts` | `Issue`・`ValidateOptions`・`ArgBinding`・`ElementScope` |
| `codes.ts` | 確認結果のコードの一覧 `ISSUE_CODES`（重さ・spec §8.2 の項目・短い説明）と `makeIssue` |
| `expr.ts` | 論理式・数式の字句解析・構文解析・評価（`ExprParser.js` の書き写し）と、利用者向けの誤りの検出 |
| `path.ts` | 変数パスの解決（3種類の解決関数の書き写し）、パスの書き方の確認、値の要約 |
| `template.ts` | `#{…}` の解析・展開、文中アイコン（`:` 区切り）の分割 |
| `values.ts` | 色のリテラル・色名・JSON の誤りの位置・`genfunc-params` の展開（`GenerateObj.expandParams` の書き写し） |
| `funcIndex.ts` | 関数の索引（エンジンと同じ登録規則）と、関数が呼び出し側から受け取る `$引数` の計算 |
| `funcCycles.ts` | 呼び出しの循環・展開の順による取りこぼし |
| `analyze.ts` | 文書全体の解析（要素ごとの文脈と `$引数` の有効範囲）、置き場所・必須の子・id の重複 |
| `attrChecks.ts` | 属性ごとの確認（論理式・数式・テンプレート・変数パス・genfunc-params・data-style・参照・値） |
| `evaluate.ts` | その場の評価（真偽・数値・展開後の文字列・配列の件数） |
| `candidates.ts` | 変数の候補 |
| `index.ts` | 入口（公開 API） |
| `*.test.ts` | `expr.test.ts`（式・テンプレート・パス）、`engineParity.test.ts`（エンジンとの突き合わせ）、`validate.test.ts`（確認項目ごと・API）、`samples.test.ts`（サンプル16件） |

## 2. 式の文法とエンジンとの対応

### 2.1 字句（`tokenize`。`ExprParser.tokenize` と同じ規則）

- 空白は半角スペースだけ。タブ・改行・全角の空白は識別子の一部になる。
- `and` / `or` は小文字で、後ろが空白・`)`・式の終わりのときだけキーワード（`and(` は識別子 `and` と `(`）。
- `!=` は `!` より、`<=` `>=` は `<` `>` より先に見る。`==` は区切りになるが、`=` 1つは識別子の一部。
- 区切り（空白・`(`・`)`・`!`・`==`・`+ - * /`・`< >`）までの語が `Number()` で数値になれば NUMBER（`0x10`・`1e3`・`Infinity` も）、それ以外は IDENT。
- 字句には位置 `[start, end)` を付ける（エンジンとの違いはこれだけ）。

### 2.2 構文と評価

| 書式 | 文法（エンジンと同じ） | 評価 |
|---|---|---|
| 論理式（`evaluateExpr(e, "bool")` = `ExprParser.eval`） | `or := and (or and)*`、`and := not (and not)*`、`not := ! not \| primary`、`primary := ( or ) \| cmp`、`cmp := value (op value)?`、`value := NUMBER \| IDENT` | 比較は両辺が数値にできれば数値、それ以外は `String(v ?? "")`。比較なしは `!!v` |
| 数式（`"num"` = `evaluateNumber`） | `add := mul ((+\|-) mul)*`、`mul := unary ((*\|/) unary)*`、`unary := - unary \| primary`、`primary := ( add ) \| NUMBER \| IDENT` | 識別子は `Number(値)`。0 除算は NaN |

エンジンは構文の誤りを黙って許す。書き写しも同じ流れで評価し、そのうえで「どこで何が起きたか」を記録する。

| エンジンの動き | 解析結果 | 利用者に伝える誤り（error） |
|---|---|---|
| 値の所に値でない字句があると、読まずに undefined（数式は NaN）として進む | `problems` | `expr-value-expected`（式の終わりなら「途中で終わっている」）、空の式は `expr-empty`、`-1` は `expr-negative` |
| 最上位の式を読み終えた後の字句は無視する | `consumed`（読んだ字句の数）、`refs[].ignored`（読まれない部分の識別子） | 最初の残りの字句で分ける: `)` → `expr-paren-extra`、論理式の `+ - * /` → `expr-arith`、論理式の比較 → `expr-chained-compare`、数式の比較・`and`・`or`・`!` → `expr-compare-in-num`、それ以外 → `expr-trailing` |
| `(` の閉じ括弧が無くても式の終わりで閉じたものとして読む | | `expr-paren-missing` |
| 識別子は必ず変数として解決する | | 字句だけで分かる誤り: `'x'`・`"x"` → `expr-string-literal`、`a=1`・`=` → `expr-single-eq`、`&&`・`||` → `expr-js-op`、`AND`・`OR`・`not` → `expr-keyword-case`、`and(` → `expr-keyword-space`、タブ・改行・全角 → `expr-bad-space` |
| `!` は比較全体にかかる | | info `expr-not-precedence`（`!a == b`。括弧つきなら出さない） |

- 同じ字句の位置で二重に報告しない（`a == -1` は `expr-negative` だけ）。
- `isLiteralIdent`: 識別子 `true` / `false` は解決関数がリテラルとして返すので、変数として扱わない。

### 2.3 変数の解決（survey A §5.3 の3種類）

| 関数（`path.ts`） | エンジン | 使う場所 |
|---|---|---|
| `makeResolveValue(dp, args)` | `LcdPartsObj.makeResolveValue` | `isDraw`、arrange・slot の中の `visible`、`slotNum`・`slotPoint` |
| `drawerResolveValue(dp)` | `Drawer._resolveValue`（ドット記法だけ） | **arrange・slot の外の `visible`**（祖先に arrange・slot が無い要素。arrange・slot 自身の `visible` も外として扱う） |
| `resolveDrawParam` / `resolveArgToken` / `expandTemplate` | `LcdPartsObj` の同名の関数 | テンプレート・`lcd-color`・`lcd-arg`・`genfunc-params` |

- arrange・slot の外の `visible` に `[0]` があると常に未定義になる → `expr-visible-bracket`（error）。`$引数` は `arg-undeclared`（error）で「isDraw に書くか arrange・slot の中に置く」と伝える。
- `checkPathSyntax`: エンジンは `a..b`・`a[0`・`a[b]` を黙って読む（`a[b]` は変数ではなく名前 `b`）ので、`名前(.名前|[数字])*` に合わない書き方を `var-path-syntax`（warning）にする。

### 2.4 テンプレート（`template.ts`）

- 参照はエンジンと同じ正規表現 `/#\{([^}]+)\}/g`。中身を trim し、`$` で始まれば引数。
- 参照にならなかった `#{` は文字のまま出る: 閉じ忘れ → `template-unclosed`（error）、`#{}` → `template-empty-ref`（warning）。`#{ }` で囲まない `$名前` → `template-bare-arg`（warning。古い文書の誤り。C §8）。
- 文中アイコン（`splitIconText`）: **展開後**の文字列に `:` があればアイコンの書き方。`:` で分け、奇数番目がキー。`:` が奇数個なら描かない（`TextDrawer.createIconTextByArea`）。
  - 変数の値によらない確認（`analyzeIconTemplate`）: 参照の部分を伏せて文字の部分の `:` を数え、参照を含まない区切りのキーを取り出す。
  - 縦書き（`axis="vertical"`）の textBox はアイコンの書き方にならないので確かめない。text（複数行）は `\n`（2文字）と改行で行に分けて行ごとに確かめる。

## 3. 文書の解析と `$引数` の有効範囲（`analyze.ts`）

### 3.1 要素ごとの文脈（`Ctx`）

| 項目 | 内容 |
|---|---|
| `parentEl` / `parentKind` / `ancestorKinds` | **実効の**親・祖先。関数の中身の一番上の要素は、呼び出しの親・祖先に置き換える（エンジンは呼び出しの位置に展開する） |
| `inContainer` | 祖先に arrange / slot があるか。`null` は不明（呼び出し元の分からない関数の中） |
| `args` | 親の位置で有効な `$引数`（`ArgBinding`。外側の宣言を引き継ぎ、同じ名前は内側が優先） |
| `parentArgMap` | 親 arrange の宣言（`lcd-arg="名前, 名前"`）で配列になったもの |
| `funcName` / `callEl` | 関数の中なら関数名 / 関数の中身の一番上の要素なら呼び出しの要素（呼び出し側の属性がコピーされる） |

要素の `scope` = `args` ＋ 自分の `lcd-arg` の宣言。`lcd-arg` の右側だけは `args`（自分の宣言を含めない）で解決し、それ以外の属性（`isDraw`・`visible`・`slotPoint`・`lcdText`・`lcd-color` …）は `scope` で解決する（ArrangeObj は複製ごとの引数で子を作るため）。

### 3.2 `lcd-arg` の宣言（`bindOwnArg`）

- 処理される場所（`lcdArgEffective`）: 親が arrange・slot、または arrange・slot の中の group（`_buildContainerChildren`）。関数の中身の一番上は呼び出しの親で決まる。それ以外（svg 直下・その外の group の中）は効かない（定義表の dead → `attr-dead`）ので宣言しない。
- 右側の解決はエンジンと同じ順: 親 arrange の宣言 → `$引数`（親の位置）→ 変数リスト。
- 値の例（`ArgBinding.sample`）: 配列の**最初の要素**。これで `$名前.キー` の有無（`arg-key-missing`）と型を確かめる。配列でない → `broken`（エンジンでは `$名前` が未定義。宣言側で `lcdarg-not-array` を出し、参照側では重ねて出さない）。空の配列・変数リストが無い・引数の値が不明 → `known: false`（確かめない）。
- arrange・slot の中の group で `lcd-color` が配列かつ groupArea があると、色の複製が優先されて `lcd-arg` は無視される（B §2.6）→ 宣言せず `lcdarg-ignored-by-color`。

### 3.3 関数（spec §7）

1. 本体をルートから辿る（関数定義の中身は飛ばす）。`lcd-funcCall` に出会ったら、呼ばれる関数の**最初の呼び出し**の文脈（呼び出しの親・祖先・`inContainer`・呼び出しの `scope`）を記録する。
2. 記録のある関数の中身を、その文脈で辿る。中の呼び出しで新たに記録された関数も続けて辿る。
3. 呼び出しの無い関数・使われない定義（同じ名前の前の定義、funcArea の無い定義）は「呼び出し元が不明」の文脈（`parentKind: "funcDef"`、`inContainer: null`）で辿る。各定義はちょうど1回辿る。
4. `funcArgSamples`（関数名 → 引数名 → 変数リストのパス。パスの値をそのまま `$引数` の値にする）があれば、呼び出しの引数より優先して束縛する。

- **関数の中で宣言されていない `$引数` は警告しない**（呼び出し側で渡すもの）。
- 呼び出し側（関数の外の呼び出しだけ）で、関数が受け取る引数（`funcIndex.externalArgs`: 中で使う `$名前` のうち中の `lcd-arg` で宣言していないもの。中で呼ぶ関数の分もたどる）が `scope` にあるかを確かめる → `func-arg-missing`（error）。関数の中の呼び出しは、外側の呼び出しで確かめる。
- 定義表を引く文脈（`schemaCtx`）も実効の親・祖先にする。呼び出し元が不明なときは祖先の末尾が `funcDef` なので、定義表は親・祖先の条件で絞らない（02a §4）。必須の属性のうち親・祖先で決まるもの（`slotPoint` など）はそのとき確かめない。
- 関数の中身の一番上の要素の必須の属性は、呼び出し側にあればよい（コピーされる）。逆に呼び出しの `slotPoint` は、中身の一番上の要素がすべて持っていればよい。
- 登録の規則（`buildFuncIndex`）はエンジンと同じ: svg 直下の lcd-funcDef（model の classify で funcDef のもの）のうち funcArea を持つものだけ。同じ名前は後の定義、展開の順は名前が最初に登録された順。

### 3.4 変数リストが無いとき

変数の有無（`var-missing`・`arg-key-missing`・`lcdarg-not-array`・`num-nan`・展開後の文中アイコン など）は確かめず、構文・置き場所・参照・`$引数` の宣言の有無だけを確かめる。結果の先頭に info `vars-not-loaded` を1件（ルート要素に）入れる。

## 4. 確認の順序

`analyzeDocument` は要素ごとに次を行い、最後に文書単位の確認をする。結果は要素の文書順（同じ要素の中は出した順）。

1. 置き場所（`getPlacement(実効の親, 種類, { insideContainer })`。no → `place-invalid`、warn → `place-ignored`）。svg 直下以外の lcd-funcDef → `place-funcdef-not-root`。
2. 必須の子（`getPlacementRule(種類).required`。group の groupArea は実効の親が arrange・slot のときだけ）。
3. 必須の属性（`getAttrDefs(…, { includeDead: false })` の `required`。条件付き（縦書きの `spacing`）も）。
4. 属性ごと（`checkAttribute`）: `url(#id)`・`href="#id"` の参照 → `lcdParts` の値 → 定義表の分類（dead → `attr-dead` / `attr-typo`、unknown → `attr-unknown`、標準SVG → ここまで）→ 呼び出しの属性の上書き → 書式・名前ごとの確認。
5. 文書単位: 関数の循環・展開の順・同じ名前の定義、id の重複。

## 5. 確認項目とコードの対応表

spec §8.2 の表の各行と、出すコード。重さは `ISSUE_CODES` の既定（コードごとに固定）。「変数リストに無い」は warning、構文の誤りは error（spec §8.2）。

| spec §8.2 の対象 | 確認する内容 | コード（重さ） |
|---|---|---|
| 全体 | 変数リストが無い | `vars-not-loaded`（info） |
| 論理式（`isDraw`・`visible`） | 構文 | `expr-empty` `expr-value-expected` `expr-trailing` `expr-paren-extra` `expr-paren-missing` `expr-chained-compare`（error） |
| | 使えない書き方 | `expr-string-literal` `expr-negative` `expr-arith` `expr-single-eq` `expr-js-op` `expr-keyword-case` `expr-keyword-space` `expr-bad-space`（error）、`expr-not-precedence`（info） |
| | 変数の有無 | `var-missing`（warning）、`var-path-syntax`（warning） |
| | `$引数` がその場所で使えるか | `arg-undeclared`（error）、`arg-key-missing`（warning）、arrange の外の visible の `[0]` → `expr-visible-bracket`（error） |
| 数式（`slotNum`・`slotPoint`） | 構文 | 論理式と同じコード、比較・論理演算 → `expr-compare-in-num`（error） |
| | 変数の有無 | `var-missing` `arg-undeclared` `arg-key-missing` |
| | 結果が数値になるか | `num-nan`（warning）、範囲外・0 以下 → `num-slot-range`（warning） |
| テンプレート（`lcdText` など） | `#{…}` の閉じ忘れ・空・囲まない `$` | `template-unclosed`（error）、`template-empty-ref` `template-bare-arg`（warning） |
| | 変数の有無・`$引数` の宣言 | `var-missing` `arg-undeclared` `arg-key-missing` |
| | `lcdText` の `:` が対になっているか | 文字の部分だけで奇数 → `text-icon-unpaired`（error）、変数の値を入れると奇数・変数リストが無く文字の部分が奇数 → `text-icon-unpaired-value`（warning） |
| | アイコンのキーがアイコン辞書にあるか | `text-icon-unknown`（warning。アイコン辞書を渡したときだけ） |
| | numbering の `symbolText`・`numberText` の `:`（例外になる） | `numbering-colon`（error）、`numbering-colon-value`（warning） |
| | `outlineWidth` が数値か | `value-number-template`（warning） |
| 変数パス（`lcd-color`・`lcd-arg`） | パスの有無 | `var-missing` `arg-undeclared` `arg-key-missing` `var-path-syntax` |
| | `lcd-arg` の右側が配列か | `lcdarg-not-array`（warning）、空の配列 → `lcdarg-empty-array`（info） |
| | `lcd-color` の色名・`#{}`・値の型 | `color-literal-name` `color-template`（error）、`color-invalid` `var-type`（warning） |
| | 古い書式・書き方 | `lcdarg-old-format`（error）、`lcdarg-no-colon`（warning）、`lcdarg-bad-name` `lcdarg-template`（error）、`lcdarg-ignored-by-color`（warning） |
| `genfunc-params` | JSON として読めるか | `json-parse`（error。位置つき）、`json-not-object`（error） |
| | `genfunc` が3種類のどれか | `genfunc-unknown`（error） |
| | 知らない引数名・効かない引数 | `genfunc-unknown-key` `genfunc-dead-key`（warning。入れ子のキーは `key` が `colors.topFill` の形） |
| | `$引数` の使用 | `genfunc-arg`（error） |
| | 値の型 | `genfunc-type`（warning。`"#{変数}"` は値の型も。null は既定値の上書きなので問わない） |
| | `lineLabel` 使用時の `wholeLength` の不足 | `genfunc-lineLabel-wholeLength`（warning） |
| | `"#{変数}"` が変数リストに無い（引数が省かれる） | `genfunc-ref-omitted`（warning）。文中の `#{}` は `var-missing` |
| `data-style` | JSON として読めるか | `style-parse`（error） |
| | 特別扱いのキーの選択肢（`textAnchor`） | `style-enum`（warning） |
| 置き場所 | arrange・slot の中の text / generate など | `place-ignored`（warning）、構造が壊れる → `place-invalid`（error） |
| | slot の子の `slotPoint` 不足・縦書きの `spacing` 不足など必須の属性 | `attr-required`（error） |
| | arrange・slot・text・funcDef に必要な Area | `place-area-missing`（error）、arrange・slot の中の group の groupArea → `place-area-missing-warn`（warning） |
| | svg 直下以外の funcDef | `place-funcdef-not-root`（error） |
| | funcArea のない funcDef | `place-area-missing`（error）。呼び出し側は `ref-func-no-area`（error） |
| 参照 | `lcd-funcCall` の関数名 | `ref-func-missing`（error）、`ref-func-no-area`（error）、同じ名前の定義 → `ref-func-duplicate`（warning） |
| | `shadowId` | `ref-shadow-missing`（warning） |
| | `url(#id)`・`href="#id"` | `ref-url-missing`（warning。重ねるヘッダー・ボディの defs にある場合があるため）、閉じ括弧なし → `ref-url-syntax`（error） |
| | `lcd-numKey` がプリセットにあるか | `ref-num-preset`（warning。プリセットのキーを渡したときだけ。`#{}` は展開してから） |
| | id の重複 | `ref-id-duplicate`（warning。2つ目以降に出す） |
| 関数（spec §7） | 呼び出し側で引数を渡しているか | `func-arg-missing`（error） |
| | 循環した呼び出し | `func-cycle`（warning） |
| | 展開の順による取りこぼし（A §3.4） | `func-nested-order`（warning） |
| | 呼び出し側の属性のコピーによる上書き | `func-call-override`（warning） |
| 値 | 選択肢にない値（揃えの `middle` など） | `value-enum`（warning） |
| | 数値・真偽にならない値 | `value-number` `value-boolean`（warning） |
| | 未知の `lcdParts` の値 | `value-lcdparts`（warning） |
| | 効かない属性・表記ゆれ | `attr-dead` `attr-typo`（warning。表記ゆれは定義表の `deadReason: "typo"` のもの） |
| | 定義表に無い属性 | `attr-unknown`（info。inner・underlay・defsItem には出さない） |

値の確認（`value-enum` `value-number` `value-boolean`）は、エンジン独自の有効な属性（`standard` でない、`status: "active"`）の固定値だけが対象。

## 6. 公開 API（`src/validate/index.ts`）

```ts
// 文書全体
validateDocument(doc: SvgDocument, options?: ValidateOptions): Issue[]
analyzeDocument(doc: SvgDocument, options?: ValidateOptions): DocumentAnalysis   // issues・scopeOf(id)・使い回し用の内部情報

// 属性単位（入力途中の値を渡せる。文書は書き換えない）
validateAttr(doc, elementId, attrName, value: string | null, options?: AttrCheckOptions): Issue[]   // null = 属性を消したとき
evaluateAttr(doc, elementId, attrName, value: string, options?: AttrCheckOptions): AttrEvaluation
getElementScope(doc, elementId, options?): ElementScope | null       // { args: ArgBinding[]; inContainer; funcName }
attrFormatOf(doc, elementId, attrName, options?): AttrDef | null

// 変数の候補
listVariableCandidates(drawParams: unknown, { format: CandidateFormat; scopeArgs?: readonly ArgBinding[]; maxDepth?; limit? }): VariableCandidate[]
candidateFormatFor(def: AttrDef): CandidateFormat | null   // "boolExpr" | "numExpr" | "template" | "color" | "lcdArg" | "jsonRef" | "any"

// 低水準（入力欄の色付け・試験用）
tokenize(expr); analyzeExpr(expr, mode); evaluateExpr(expr, mode, resolve?)
analyzeTemplate(text); expandTemplate(text, dp, args); splitIconText(text); analyzeIconTemplate(text)
expandKeys / resolveDrawParam / resolveArgToken / makeResolveValue / drawerResolveValue / checkPathSyntax / summarizeValue / kindOfValue
ISSUE_CODES, levelOf(code)

interface ValidateOptions {
  drawParams?: unknown;                       // 無ければ変数の有無を確かめない
  iconList?: Record<string, unknown> | null;  // 無ければ文中アイコンのキーを確かめない
  presetKeys?: readonly string[] | null;      // 無ければ lcd-numKey の参照先を確かめない
  funcArgSamples?: Record<関数名, Record<引数名, 変数リストのパス>> | null;
}
interface AttrCheckOptions extends ValidateOptions { analysis?: DocumentAnalysis }
interface Issue { elementId; attr?; key?; level: "error" | "warning" | "info"; code: IssueCode; message; range?: [開始, 終了] }
interface AttrEvaluation { available; kind: "bool" | "number" | "text" | "value" | "json" | "none"; display; value?; note?; arrayLength?; iconLines? }
interface VariableCandidate { path; insertText; type; summary; isArg; length? }
```

- `Issue.range` は属性の値の中の文字の位置 `[開始, 終了)`。JSON 属性では `key` に中のキー（入れ子は `.` でつなぐ）。
- `AttrEvaluation.display` は入力欄の下にそのまま出せる文（「真」「偽」「1.5（四捨五入して 2）」「"次は渋谷"」「配列 8件（8個に複製）」など）。評価できないときは `available: false` で、`display` に理由（「変数リストが読み込まれていない」「$st の値が分からない（関数の呼び出し元が無い。引数の試験値を指定すると評価できる）」）。構文に誤りがあっても、エンジンが読む範囲で評価した結果を返し `note` で知らせる。
- 候補の絞り込み: `lcdArg` = 配列だけ、`color` = 文字列と文字列の配列、`boolExpr` = 真偽・数値・文字列・null・`.length`、`numExpr` = 数値・真偽・数値の文字列・`.length`、`template` = 文字列・数値・真偽・`.length`（`#{…}` で囲んだ `insertText`）、`jsonRef` = 何でも（`$引数` は出さない）。配列は `[0]` だけを辿る。式の区切りになる文字を含むキーは出さない。

## 7. 画面側が繋ぐ方法

1. **文書の確認**: `doc.subscribe` で版（`doc.version`）が変わったら、少し待って `analyzeDocument(doc, { drawParams, iconList, presetKeys, funcArgSamples })` を作り直す（jsdom でサンプル最大の defaultLineSVG.svg（約160要素）が約 20 ms）。`analysis.issues` を警告の一覧に出し、押したら `elementId` の要素と `attr` の欄へ移動する（`range` があれば欄の中の位置を選ぶ）。
2. **入力欄**: キー入力ごとに `validateAttr(doc, id, name, 入力中の値, { ...入力, analysis })` と `evaluateAttr(...)` を呼ぶ。`analysis` は 1 で作ったものを渡す（版が違えば自動で作り直す）。
3. **候補**: `const def = attrFormatOf(doc, id, name, { analysis })`、`const fmt = def && candidateFormatFor(def)` が null でなければ、`listVariableCandidates(drawParams, { format: fmt, scopeArgs: analysis.scopeOf(id)?.args })` を出す。テンプレートは `insertText`（`#{…}`）を入れる。定義表の `args: "containerOnly"` の欄（isDraw・visible）で `scopeOf(id).inContainer === false` なら `$引数` は出さない（`scopeArgs` を渡さない）。
4. **関数の引数の試験値**（spec §7）: 画面で関数ごとに引数 → パスを指定し、`funcArgSamples` として渡す（SVG には保存しない）。関数の引数の一覧には `analysis.internal.index.funcs.externalArgs.get(関数名)` が使える（model の `funcArgs` は属性の書式を見ずに `$` を拾うので、確認と同じ結果にしたいならこちら）。
5. **変数リストが無い**: `vars-not-loaded`（info）を一覧の先頭に出す。`evaluateAttr` は変数を含まない式（`1 == 1` など）だけ評価できる。

注意:

- `validateAttr` は、値を変えたことによる**他の要素への影響**（`lcd-arg` を変えたときの子の `$引数`、id を変えたときの参照、関数の中身を変えたときの呼び出し側の `func-arg-missing` など）を含まない。それは文書に書いた後の `analyzeDocument` で出る。
- 関数の中身は**最初の呼び出し**の文脈でだけ確かめる。別の場所からも呼ぶ場合、その場所での置き場所・`$引数` のキーの違いは出ない（引数を渡しているかは全部の呼び出しで確かめる）。
- 警告があっても保存はできる（spec §8.2）。重さで保存を止めない。

## 8. サンプル16件での結果（`samples.test.ts`）

`public/samples/drawParams.json`・`iconList.json`、`public/iconPresets/N_*.svg` のキーで確かめた結果（16件の合計）。

| コード | 件数 | 内容と判断 |
|---|---|---|
| `error:ref-url-syntax` | 2 | **本当の誤り**。tokyu・JR_central の `doorAnim.svg` の `fill="url(#backGradient"`（閉じ括弧なし。survey D §2.9） |
| `warning:var-missing` | 132 | サンプルの変数リストに無い変数（trainTypeChange.svg の `trainTypeChange.*` など 46×2、`platform.isDrawOther` など 10×2、headerSVG の `whole.trainTypeZh` など 7×2、infoMessage の `message.text`・`pages.*` 3×2）。本番の Controller が作る変数（D §3.1）で、別の変数リストでは有効 |
| `warning:genfunc-ref-omitted` | 72 | platform.svg の train の `"#{platform.train.cars}"` など。変数リストに無いので引数が省かれ既定値になる（上と同じ理由） |
| `warning:attr-dead` | 46 | D §2.4 の効かない属性: textBox の `base`（12）、`data-basePoint`（20）、group の `argDirection`（4）、arrange・group の `visibility`（10） |
| `warning:attr-typo` | 16 | `keyTime`（12。正しくは keyTimes）、`data-textHeightRatio`（4） |
| `warning:ref-id-duplicate` | 10 | doorAnim の `id="background"`（D §2.9）、headerSVG の `header-stationNameText(Eng)` |
| `warning:ref-url-missing` | 8 | trainTypeChange.svg の `url(#outlineGradient)`。定義は headerSVG の defs にあり、重ねて描くと解決する（エンジンはヘッダーとボディの defs を合わせる） |
| `warning:value-enum` | 4 | defaultLineSVG・overLineSVG の textBox の `lang="jp"`（ja 以外は en と同じ扱いなので、日本語の字の大きさの補正が効かない可能性） |
| `warning:arg-key-missing` | 2 | transfers.svg の関数 transferBox の `isDraw="$transfer.station.isDraw"`。サンプルの `transfers.transferList[0][0].station` に `isDraw` が無い（変数リストの側の不足） |

- error はテンプレートの誤記の2件だけで、誤検出は無い。info は出ない（`expr-not-precedence`・`attr-unknown` は0件）。
- 変数リストを渡さないときは、上の表から変数に関するもの（`var-missing`・`genfunc-ref-omitted`・`arg-key-missing`）が消え、`vars-not-loaded` が各ファイル1件ずつ出る。
- 確認の途中で直した誤検出: 関数の中身の一番上の要素の `slotPoint`（呼び出し側の `slotPoint="auto"` がコピーされる）を必須の属性の不足と判定していた → 呼び出し側の属性を見るようにした。`"highlightCarId": null` を型の不一致と判定していた → null は既定値の上書きなので型を問わないようにした。`visibility` を表記ゆれと呼んでいた → 定義表の `deadReason` が `typo` のものだけを表記ゆれにした。

## 9. 試験

| 試験 | 内容 |
|---|---|
| `engineParity.test.ts` | エンジンの `ExprParser.js`・`LcdPartsObj.js`・`GenerateObj.js` を `vm` で読み込み、`Drawer._resolveValue` はメソッドの本文を取り出して評価する。サンプルの全式＋境界の入力約100件＋乱数で作った式3000件について、字句（種類と値）・論理式の評価（2種類の解決関数）・数式の評価・**エンジンが実際に解決した識別子の並び**が一致することを確かめる。パス・テンプレート・`expandParams` も突き合わせる |
| `expr.test.ts` | 式の各誤りのコード、問題の無い式、変数の一覧と読まれない部分、テンプレートの解析、パスの書き方 |
| `validate.test.ts` | §5 の全コード（`vars-not-loaded` を含む）について「無効な入力で出る」「有効な入力で出ない」。`$引数` の有効範囲（入れ子、lcd-arg の右側、arrange の外の group、arrange の中の group）、関数（未宣言の引数、呼び出し側の引数、中で呼ぶ関数の引数、呼び出しの値で中を確かめる、試験値、置き場所）、`validateAttr`・`evaluateAttr`・候補 |
| `samples.test.ts` | §8 の集計と、error が本当の誤りの2件だけであること |

## 10. エンジンと再現しなかった挙動・割り切り

| 項目 | 内容 |
|---|---|
| 関数の複数の呼び出し | 関数の中身は最初の呼び出しの文脈でだけ確かめる（§3.3） |
| 3段以上の関数の展開 | 取りこぼしは `func-nested-order` で知らせるが、取りこぼした後の中身（展開されない呼び出しが残った状態）の確認はしない |
| lcd-arg の値の例 | 配列の最初の要素だけで確かめる（`argOrder="1"` のときエンジンの最初の複製は最後の要素だが、要素の型はそろっている前提） |
| `shadowId` の参照 | 文書のどこかに同じ名前の mulShadow があればよいとした（エンジンは「ルート直下＋同じ入れ物の直下」など経路で見える範囲が違う。B・C の調査） |
| `url(#id)` | このファイルの id だけを見る（重ねる SVG の defs は見ない）。そのため warning にした |
| 色のリテラル | `#…` の16進の桁数と `rgb(` の閉じ括弧だけを確かめる。CSS として正しいかは見ない |
| `visible` の解決 | arrange・slot の外の `visible` の解決（`Drawer._resolveValue`）はブラケットを読まない点まで再現したが、`a..b` のような崩れたパスの細かな違い（`split('.')` の空のキー）は `var-path-syntax` で知らせるだけ |
| アニメーション・言語の切り替え | `langChange` で `visible` だけが評価し直されること（`lcdText` は再展開されない）は確認の対象外 |
| 文字の位置 | `range` は属性の値の中の位置。XML の実体参照（`&lt;` など）を解いた後の値での位置 |

## 11. src/schema・src/model への申し送り（直していない）

- `src/model/funcs.ts` の `extractDollarNames` / `funcArgs` は全属性の値から `$名前` を正規表現で拾うので、`lcdText="$5"` のような文字や `genfunc-params` の中の `$` も引数として数える。確認では属性の書式に合わせて読む `funcIndex.externalArgs` を使った。画面の「関数の引数の一覧」もこちらに合わせるのがよい。
- 定義表（`src/schema`）: arrange・group の `visibility` は `correctName: "visible"` だが `deadReason` は `notOutput`。確認は `deadReason: "typo"` のものだけを表記ゆれ（`attr-typo`）とし、`visibility` は `attr-dead`（「visible のつもりなら visible と書く」を添える）にした。
- 定義表の `lang`（ja / en）は `lang="jp"` を選択肢外として `value-enum` になる。サンプルに4件ある。エンジンの扱い（ja 以外は en）どおりなので定義表は直していない。

> 段階4b（`docs/design/04b-validate-ui.md` §7）で、上の1点目（model の `$引数` の数え方を書式に合わせて読む）と2点目（定義表の `visibility` から `correctName` を外し、説明を「表示の条件には visible / isDraw を使う」にした）を直した。
