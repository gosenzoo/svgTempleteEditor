# 詳細設計 02a: パラメータ定義表（段階2a）

上位設計 `spec.md` §4（扱う要素）・§5（パラメータ定義表）・§8.2（確認する内容）・§11（マニュアル）の詳細。
根拠は `docs/survey/A〜D`。食い違いは `public/engine/` のコードで確かめた（§8）。

---

## 1. 目的と範囲

- 全要素・全属性を1つの定義表（`src/schema/`）にまとめ、**入力欄（段階2）・確認（段階4）・マニュアル（`docs/manual.md`）**の共通の元にする。
- React / Next.js に依存しない純粋な TS（`spec.md` §2 移植性の決まり 3）。DOM にも依存しない（試験だけ jsdom を使う）。
- 種類の判定（DOM の要素 → 種類）は `src/model/`（classify.ts）が持つ。定義表は「種類ID と文脈（要素名・親・祖先）」を受け取って属性を返す。

## 2. ファイル構成

```
src/schema/
├─ types.ts            型（KindId・ValueFormat・AttrDef・JsonKeyDef・GenfuncDef・KindInfo・PlacementRule など）
├─ kinds.ts            種類の一覧（KIND_IDS）・lcdParts との対応・種類ごとの情報（表示名・説明・記述例・ひな形）
├─ attrs/
│   ├─ helpers.ts      種類の組・定義を短く書く関数・childRoleAttr（効く定義と効かない定義の組を作る）
│   ├─ common.ts       共通の属性（lcdParts・isDraw・visible・アニメーション・transform・filter・配置の子側・lcd-arg・slotPoint・lcd-color・shadowId）
│   ├─ containers.ts   group / arrange / slot と各範囲（groupArea / arrangeArea / slotArea / funcArea / textArea）
│   ├─ text.ts         textBox / text / textLine / numbering
│   ├─ misc.ts         固定画像・generate・funcDef / funcCall・mulShadow、種類によらない効かない属性（GLOBAL_DEAD_ATTRS）
│   └─ svg.ts          標準SVGの属性（要素名ごとの形状・見た目・グラデーション・ルート・id）と素通しの一覧
├─ dataStyle.ts        data-style のキー
├─ genfunc.ts          genfunc（rail / platform / train）ごとの引数
├─ formats.ts          属性の分類（CATEGORY_INFO）・値の書式6分類（VALUE_FORMAT_INFO）・式の文法（Markdown）
├─ placement.ts        置き場所の規則（PLACEMENT_RULES）と判定関数
├─ notes.ts            エンジンの既知の注意点（ENGINE_NOTES）
├─ manual.ts           マニュアルのパラメータの章を作る（generateParameterChapter / mergeManual）
├─ index.ts            入口（定義の集約と参照関数）
├─ testHelpers.ts      試験専用: SVG を歩いて種類と文脈を求める最小限の判定
└─ *.test.ts           schema / samples / manual の単体試験
scripts/generateManual.mjs   docs/manual.md の生成（§6）
```

## 3. 型（`types.ts`）

### 3.1 種類ID（`KindId`）

`src/model/kinds.ts` の `ElementKind` と同じ23個の文字列（共有の契約。変えるときは両方を直す）。

`root` `static` `image` `textBox` `text` `textArea` `textLine` `numbering` `group` `groupArea` `arrange` `arrangeArea` `slot` `slotArea` `generate` `funcCall` `funcDef` `funcArea` `mulShadow` `defs` `defsItem` `underlay` `inner`

### 3.2 属性定義（`AttrDef`）

1件 = 「1つの属性名 × 対象の種類の組 × 条件」。同じ属性名でも、種類や親によって意味・状態が違えば別の定義にする（例: `axis` は slot と textBox で別物、`lcd-fitX` は親が arrange なら有効・それ以外は効かない）。

| 項目 | 型 | 内容 |
|---|---|---|
| `name` / `label` | string | 属性名（大文字小文字を区別）/ 表示名 |
| `category` | `AttrCategory` | 入力欄の分類: geometry（位置と大きさ）/ condition（表示条件）/ layout（配置）/ text（文字）/ color（色と影）/ kindSpecific（種類固有）/ svg（SVG標準）。定義表にない属性は入力欄の「その他の属性」 |
| `kinds` | KindId[] | 対象の種類 |
| `tagNames` | string[]? | 要素名の条件（rx は rect / ellipse だけ、など） |
| `parentKinds` / `notParentKinds` | KindId[]? | 親の種類の条件 / 除外 |
| `ancestorKinds` / `notAncestorKinds` | KindId[]? | 祖先（親を含む）の条件 / 除外（lcd-arg は「arrange・slot の中」） |
| `conditionNote` | string? | 条件の説明（マニュアル・ヒント） |
| `format` | `ValueFormat` | 値の書式6分類: fixed / boolExpr / numExpr / template / varPath / jsonRef |
| `type` | `ValueType` | number（整数・範囲・単位）/ string（候補）/ boolean（"true" のみ真）/ enum（選択肢・選択肢外の扱い）/ color / json（dataStyle・genfuncParams）/ text（複数行）/ expr / idList / svg（transform・points・path など） |
| `default` / `defaultNote` | string \| null / string? | 書かなかったときにエンジンが使う値（SVG に書く形）。null は「初期値なし」。値で書けないもの（「要素の y」など）は defaultNote |
| `required` | `true` \| `{ whenAttr, equals }` | 必須（無いと描画されない・壊れる）。条件付き（縦書きの spacing） |
| `description` / `caution` | string | 説明・注意 |
| `status` | `"active"` \| `"dead"` \| `"editorOnly"` | 有効 / 効かない / エディタ専用（エンジンは読まないが目印・操作に使う。Area の fill、`data-keep-ratio` など） |
| `deadReason` / `correctName` | | 効かない理由（unread / noEffect / typo / notOutput）/ 表記ゆれの正しい名前 |
| `source` | string[] | 根拠（survey の節。例 "A §4.1"） |
| `standard` | boolean? | 標準SVGの属性か |
| `managed` | boolean? | エディタが管理する属性（lcdParts・lcd-funcDef。入力欄で直接は変えない） |
| `args` | `"allowed"` \| `"notAllowed"` \| `"containerOnly"` | `$引数` が使えるか（containerOnly = arrange・slot の中でだけ解決できる） |
| `ref` | `"shadowId"` \| `"funcName"` \| `"defsUrl"` \| `"numPreset"` | 参照先の確認の種類（§8.2「参照」） |

### 3.3 JSON の中身（`JsonKeyDef`・`GenfuncDef`）

- `JsonKeyDef`: key / label / type（`JsonValueType`: number / string / boolean / enum / color(nullable) / object(keys, merge) / array / record / union）/ default（JSON の値）/ innerDefault（生成関数の分割代入の既定値。通常は使われない）/ description / caution / status / role（data-style の special・css）/ cssName / source。
- 入れ子のキーは `type.kind === "object"` の `keys` に入れる（platform の `colors.*`、train の `highlight.*`・`lineLabel.*`、data-style の `stroke.*`）。`merge` はマージの仕方（replace = 丸ごと置換、oneLevel = 既定値と1段マージ）。
- `GenfuncDef`: name / label / description / params / mergeNote / example / cautions / source。

### 3.4 その他

- `KindInfo`: id / label / lcdParts / tagNames / drawn / description / example（記述例）/ template（新規追加時のひな形）/ notes / source。
- `PlacementRule`: parent / allowed（追加で選べる子）/ ignored（置けるが描かれない子と理由）/ required（必須の子: kind・severity・whenParentKinds・message・multiple）/ note。
- `Placement`: `src/model/kinds.ts` と同じ形 `{ level: "ok" } | { level: "warn" | "no"; reason }`。

## 4. 文脈による絞り込み（`matchesContext`）

```ts
interface AttrContext {
    tagName?: string;                    // 要素名（ローカル名）
    parentKind?: KindId | null;          // null = ルート要素
    ancestorKinds?: readonly KindId[];   // 近い順。親を含む
}
```

- 文脈に**無い**情報の条件は満たしているものとみなす（マニュアルや、文脈の一部しか分からない呼び出しのため）。
- 親が `funcDef`、または祖先に `funcDef` があるときは、呼び出した場所が分からないので親・祖先の条件で絞らない（funcDef の外側の祖先は「不明」として扱う）。
- 条件違いの定義が両方当てはまったとき（文脈が足りないとき）は、`getAttrDefs` が名前ごとに1つにまとめる。優先順は active ＞ editorOnly ＞ dead。
- 試験で、全種類 × 置ける親 × 祖先の型 × 要素名の組み合わせで、当てはまる定義の名前が重複しないことを確かめている（funcDef を挟む場合を除く）。

**効かない場所の登録**: 「親が arrange のときだけ効く」属性（lcd-holAlign・lcd-fitX・slotPoint など）は、`childRoleAttr` で「効く定義」と「親が違うときの効かない定義（notParentKinds）」を組で作る。こうしておくと、確認（段階4）で「効かない属性」の警告を定義表だけで出せる。

## 5. 参照用の関数（`index.ts`）

```ts
// 属性
matchesContext(def: AttrDef, kind: KindId, ctx?: AttrContext): boolean
matchAttrDefsRaw(kind: KindId, ctx?: AttrContext): AttrDef[]                    // 重複を除かない（試験用）
getAttrDefs(kind: KindId, ctx?: AttrContext, options?: { includeDead?: boolean }): AttrDef[]  // 分類の順。既定で効かないものも含む
getAttrDef(kind: KindId, name: string, ctx?: AttrContext): AttrDef | undefined
getAllAttrDefsForKind(kind: KindId): AttrDef[]                                  // 文脈で絞らない（マニュアル用）
findDeadAttr(name: string, kind?: KindId, ctx?: AttrContext): AttrDef[]         // 種類によらないもの＋種類ごとのもの
isStandardPassthrough(name: string): boolean                                   // 標準SVGとして素通しする属性か
classifyAttr(kind: KindId, name: string, ctx?: AttrContext): AttrClass          // defined / dead / standard / unknown

// 種類・置き場所
getKindInfo(kind: KindId): KindInfo
getAllowedChildKinds(parentKind: KindId, options?: { insideContainer?: boolean }): KindId[]
getPlacement(parent: KindId, child: KindId, options?: { insideContainer?: boolean }): Placement
getPlacementRule(parentKind: KindId): PlacementRule
getRequiredChildren(parentKind: KindId, grandParentKind?: KindId | null): RequiredChildRule[]

// JSON の中身
getGenfuncDefs(): readonly GenfuncDef[]
getGenfuncDef(name: string): GenfuncDef | undefined
getStyleKeyDefs(): readonly JsonKeyDef[]
styleKeyToCss(key: string): string      // fontFamily → font-family（TextDrawer と同じ変換）

// 定数
KIND_IDS, KIND_INFO, LCD_PARTS_TO_KIND, LCD_PARTS_TYPOS, ALL_ATTR_DEFS, GLOBAL_DEAD_ATTRS,
PLACEMENT_RULES, ROOT_ONLY_KINDS, CATEGORY_INFO, VALUE_FORMAT_INFO, EXPRESSION_GRAMMAR_MD,
ENGINE_NOTES, STANDARD_PASSTHROUGH_ATTRS, SHAPE_TAGS
```

`classifyAttr` の順序: ①種類と文脈の定義（dead なら dead）→ ②種類によらない効かない属性（argDirection・data-basePoint・data-textHeightRatio・keyTime）→ ③標準SVGの素通し（SMIL・フィルター要素の属性・xmlns など）→ ④未知。

## 6. マニュアルの生成

| 項目 | 内容 |
|---|---|
| 実行 | `node scripts/generateManual.mjs`（package.json に `"gen:manual": "node scripts/generateManual.mjs"` を足す想定。依存の追加は不要） |
| 方式 | node だけで TS の定義表を読むため、vitest が使っている **vite の `runnerImport`** で `src/schema/manual.ts` を読み込み、`mergeManual()` の結果を書き出す |
| 目印 | `<!-- BEGIN GENERATED: schema（…） -->` 〜 `<!-- END GENERATED: schema -->`。この間だけを置き換え、外側（手書きの章）はそのまま残す。ファイルが無ければ手書きの章のひな形を付けて作る。目印が無ければ末尾に足す |
| 内容 | 値の書式6分類、式と変数の文法、置き場所の制限、種類ごとの説明・記述例・属性の表、data-style のキー、genfunc ごとの引数の表（入れ子は `colors.topFill` のように平らにする）、効かない属性の一覧・エディタ専用の属性、エンジンの既知の注意点 |
| 一致の確認 | `src/schema/manual.test.ts` が、docs/manual.md の生成部分が今の定義表から作ったものと一致することを確かめる（定義表を直して生成し忘れると試験が落ちる）。改行は LF にそろえて比べる |

## 7. 試験

| ファイル | 内容 |
|---|---|
| `schema.test.ts` | 種類IDが23個のまま／全種類に表示名・説明・記述例・ひな形・根拠／ひな形が XML として読め、種類の判定・置き場所・必須の子・必須の属性に合い、属性がすべて定義あり／全定義に表示名・説明・根拠／効かないものに理由・表記ゆれに正しい名前／選択肢に初期値が含まれる／文脈の組み合わせで名前が重複しない／survey の主要な属性（約90件）が定義にある／値の書式が spec §5 の例どおり／効かない属性の引き方と分類／data-style の4キー／genfunc の引数（既定値・効かない引数の印）／置き場所の規則 |
| `samples.test.ts` | public/samples の16ファイルの**全要素・全属性**が「定義あり / 効かない / 標準SVG」のどれかに分類でき、未分類が無い。lcdParts の値に表記ゆれが無い。置き場所が no の要素が無い。survey D §2.4 の効かない属性（argDirection・data-basePoint・data-textHeightRatio・keyTime・arrange の visibility・textBox の base）が効かないと分類される |
| `manual.test.ts` | 全属性・全種類・data-style の全キー・genfunc の全引数がマニュアルに載る／表の列数がそろう／目印の間だけ置き換え・冪等／docs/manual.md が最新 |

## 8. survey 同士・spec との食い違いと判断

| 項目 | 食い違い | 判断（根拠） |
|---|---|---|
| `lcd-flex` の初期値 | A §4.1 は false（LcdPartsObj）、C §1.2 は textBox で true | 両方正しい。textBox は属性が無いと true にする（`TextBoxObj.js:6`）。arrange は false。numbering は効かない |
| textBox の `shadowId` | A §4.1 は対象に textBox を含む、C は実質効かない | 効かない（noEffect）。影の処理は図形の要素だけが対象で `<text>` は対象外（C 不明点10） |
| mulShadow の置き場所 | spec §4 は「svg直下・group の中」、C §5.1 は arrange・slot の直下も | arrange・slot でも影の定義として集められる（`ArrangeObj.js`・`SlotObj.js` の `_buildContainerChildren` が `collectShadowMap` を呼ぶ）。arrange・slot の子として許可した。**spec §4 の表の更新を提案** |
| slot の直下の static | spec §4 は static を「どこでも」、B §3.5 は大きさ 0 で描かれない | slot の直下の static・image は「置けるが描かれない（warn）」。追加の候補には出さない |
| 配置の子側の属性（lcd-holAlign など） | A §4.1 は「全オブジェクト」が読む | 読むのは LcdPartsObj だが使うのは ArrangeObj だけ。arrange の子でないときは効かない属性として登録した。static・image は大きさ 0 で配置されないので常に効かない |
| static の `filter`・`visibility` | A §4.1・§9 | static は複製して出力するので、標準SVGの属性としてそのまま効く。group・arrange・slot の visibility は出力されない（notOutput） |
| image の `lcd-color` | A §7.1 | fill が付くだけで見た目は変わらないので効かない（noEffect） |
| 範囲が複数あるときどれを使うか | A・B・C で記述の粒度が違う | コードで確認: groupArea・arrangeArea・slotArea は最初、textArea・textLine・funcArea は最後 |
| 入れ子の svg | A §2.3 | group として扱われる（試験の判定もそうしている）。属性は group の定義で引く |
| `lang` の初期値 | C §1.2 | 属性なしは ja 扱い（初期値 `ja`）。ja 以外の値は en と同じ |

## 9. 後の段階への引き継ぎ

### 入力欄（段階2）

- `getAttrDefs(kind, { tagName, parentKind, ancestorKinds })` を**全部の文脈で**呼ぶ（親・祖先を渡さないと、効かない場所の属性も有効として出る）。分類（category）ごとに並べてある。
- 状態が dead の定義は、値が書かれているときだけ警告つきで表示する（`includeDead: false` で候補から外せる）。editorOnly は「エディタ専用」と表示する。`managed` は入力欄で変えない。
- 初期値の扱い: 真偽で初期値が `"true"` のもの（textBox の `lcd-flex`）は、チェックを外したら `"false"` を書く（属性を消すと真に戻る）。初期値と同じ値は薄く表示し、消すと属性ごと削除する（spec §6.3）。
- `required` の条件付き（`{ whenAttr, equals }`）は、その属性の値を見て必須の印を出す。
- JSON の入力: data-style の `letterSpacing` は文字列か辞書（union）。genfunc の object の `merge: "replace"`（platform の colors、train の labelStyleNormal・lineLabel）は、1キーだけ書くと残りが未定義になるので、入力欄では全キーをまとめて書き出すのが安全。`merge: "oneLevel"`（train の highlight）は一部だけでよい。
- 変数の候補を出す欄は `format`（boolExpr・numExpr・template・varPath・jsonRef）で判定する。`args` が `containerOnly` の欄は、arrange・slot の外では `$引数` を候補に出さない。

### 確認（段階4）

- 未知の属性は `classifyAttr(...).class === "unknown"`、効かない属性は `"dead"`（`correctName` があれば「〜の表記ゆれ」）。
- 参照の確認は `ref`（shadowId → mulShadow の shadowId、funcName → lcd-funcDef、defsUrl → defs の id、numPreset → プリセットのキー）。
- 選択肢にない値は `type.kind === "enum"` の options と比べる（`otherwise` にエンジンの扱いがある）。
- 置き場所は `getPlacement` と `getRequiredChildren`（group の groupArea は親の親が arrange・slot のときだけ必要）。

### src/model/ との関係

- `src/model/kinds.ts` の `canPlace` と `getPlacement` は同じ形の結果を返す。現時点の違い: ① arrange・slot の中の mulShadow を model は warn（「svg 直下か group の中に置く」）、schema は ok（エンジンが影の定義として集める）。② slot の直下の static・image を model は ok、schema は warn。③ textBox など子を読まない種類の中の inner を model は ok、schema は warn。規則を1か所にするため、model が `getPlacement` を使うようにすることを勧める。→ 段階2c で対応した（model の `canPlace` は `getPlacement` に委ね、`ElementKind` は `KindId` の別名にした。02c §1）。
- 種類の判定は model の classify.ts を正とする。`src/schema/testHelpers.ts` は試験用の最小限の写し（入れ物の直下の lcdParts なしは underlay、それ以外の中は inner、入れ子の svg は group）。
