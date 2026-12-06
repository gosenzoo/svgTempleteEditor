# 調査A: Drawer コア（トラバース・関数機構・共通属性・式・group/static/generate・アニメーション）

- 調査対象（読み取りのみ）: `C:\document\dev\trainLCD_claude\trainLCD_claude\public\Drawer`
- 担当ファイル（全文読了）: `src/main/Drawer.js`, `src/objects/LcdPartsObj.js`, `GObj.js`, `GroupObj.js`, `StaticObj.js`, `GenerateObj.js`, `src/utility/ExprParser.js`, `Animator.js`, `index.html`
- 補助的に参照: `src/objects/ArrangeObj.js`（1–242行。lcd-arg / 子の生成ルートの確認のみ）、`src/utility/MulShadowUtil.js`（`resolveShadows` のみ）、`src/generators/generators.js`（`GENERATORS` のキーのみ）、`public/display.html`、`public/LcdSimulator/src/LcdSimulator.js`、`doc/lcdParts.md`、`doc/lcdPartsObjectSpec.md`、`manuals/API.md`、テンプレート `pageInput/tokyu/**/*.svg`
- 根拠の行番号は調査時点のファイル内容による。パスは `src/` 以下を省略して書く場合がある（例: `Drawer.js:386`）。

---

## 1. 全体の処理の流れ

```
load(drawParams, iconList, numIconPresets, iconPresets, headerSVG, bodySVGMap)
  ├ headerSVG:  _normalizeSVGDefsRefs → _resolveFuncCalls（DOMを直接書き換え）
  ├ bodySVGMap の各SVG: 同上 → _bodySVGCache(Map: ファイル名→SVG要素)
  └ NumIconDrawer / IconDrawer / TextDrawer を生成
draw(drawParams) → DocumentFragment
  ├ _collectDefs()            ヘッダー→ボディの順に <defs> 直下を集めて1つの <defs> に
  ├ 前回の GenerateObj の cleanup()
  ├ buildTree()               毎回ツリーを作り直す（isDraw はここで評価）
  │   ├ defaultLineRoot = GroupObj(null) … ボディSVG（drawParams.page で選択）の直下要素
  │   └ root            = GroupObj(null) … ヘッダーSVGの直下要素
  └ getElement(ctx)            visible はここで評価
      出力: <defs>…</defs><g>[ボディの<g>][ヘッダーの<g>]</g>
langChange(newLangId, transTime, gapTime)
  └ drawParams.langId を書き換え、全ツリーへ langChange を伝播（visible のみ再評価＋アニメーション）
```

根拠: `Drawer.js:13-37`（load）, `:320-346`（draw）, `:349-382`（buildTree）, `:519-523`（langChange）

---

## 2. Drawer のトラバース規則

### 2.1 ヘッダーSVGとボディSVGの合成

| 項目 | 動作 | 根拠 |
|---|---|---|
| ボディの選択 | `drawParams.page` の値（ファイル名文字列）をキーに `bodySVGMap` から取得。未設定・見つからない場合はボディなし（ヘッダーだけ描く） | `Drawer.js:40-44` |
| 重ね順 | 1つの `<g>` に **ボディ → ヘッダー** の順で追加。ヘッダーが手前 | `Drawer.js:334-339` |
| defs | ヘッダー、ボディそれぞれ `svg.querySelector('defs')`（文書順で最初の1個）の **直下の子** を複製して1つの `<defs>` にまとめる。同じ `id` は先に出た方（ヘッダー優先）だけ使う。`id` のない子は常に追加 | `Drawer.js:301-317` |
| 出力 | `DocumentFragment` = `<defs>` + `<g>`。呼び出し側が表示用 `<svg>` に `appendChild` する | `Drawer.js:342-345` |
| ルート `<svg>` の属性 | ヘッダー・ボディとも、ルート `<svg>` の属性（`viewBox`, `id` 等）は出力されない。`index.html` / `display.html` はヘッダーの `viewBox` を表示用 `<svg>` に自前でコピーしている。ボディの `viewBox` は使われない | `Drawer.js:351,370`, `index.html:256-258`, `display.html` 332-339行付近 |
| funcDef の範囲 | 関数定義はSVGファイルごとに独立（ヘッダーの定義はボディから呼べない。ボディ同士も同様） | `Drawer.js:19-28` |

### 2.2 svg 直下の要素の扱い（`buildTree`）

ヘッダー／ボディのルート `<svg>` の **直下の子** を順に処理する（`Drawer.js:356-364`, `:371-380`）。

1. `lcdParts="mulShadow"` はオブジェクト化せずスキップ（事前に `MulShadowUtil.collectShadowMap` で影の辞書に登録。担当外）。
2. `<defs>` はスキップ（`_collectDefs` 経由でのみ出力される）。
3. それ以外は `_buildNode(child)` に渡し、`null` でなければ子として追加。

### 2.3 `_buildNode` の分岐（Drawer 経路）

`Drawer.js:386-515`。評価順:

1. **`isDraw` 属性があれば先に評価**。偽ならその要素と子孫を丸ごと作らない（`null`）。評価は `LcdPartsObj.makeResolveValue(drawParams, {})`（`$引数` は常に undefined）（`:388-392`）。
2. `lcdParts` の値（および tagName）で分岐:

| 条件 | 生成オブジェクト | 備考 | 根拠 |
|---|---|---|---|
| tagName が `svg`（入れ子の `<svg>` を含む）または `lcdParts="group"` | `GroupObj` | 子を `_buildNode` で再帰処理。`lcd-color`・`shadowId` の処理は `lcdParts="group"` のときだけ | `:397-437` |
| `static` | `StaticObj` | `shadowId` 解決後 `MulShadowUtil.applyMulShadow` | `:438-447` |
| `textBox` | `TextBoxObj`（担当外） | `shadowId` 適用あり | `:448-457` |
| `text` | `TextBlockObj`（担当外） | 影の適用なし | `:458-460` |
| `numbering` | `NumIconObj`（担当外） | 影の適用なし | `:461-463` |
| `arrange` | `ArrangeObj`（担当外） | 生成直後に `setSize(width,height)` で arrangeArea に圧縮 | `:464-486` |
| `slot` | `SlotObj`（担当外） | arrange と同じ ctx | `:487-505` |
| `generate` | `GenerateObj` | 後始末用に `_generateObjs` に記録 | `:506-511` |
| それ以外（`lcdParts` なし・未知の値・`groupArea`・`arrangeArea`・`funcArea`・`slotArea`・`textArea` など） | `null` | **要素も子孫も出力されない** | `:513-514` |

- `lcdParts` を持たない要素（`<rect>`, `<image>`, `<style>`, `<g>` など）は、`static` の子孫である場合を除き **一切描画されない**。tokyu テンプレートでは、参考画像 `<image href=... opacity="0.2">` を `lcdParts` なしで svg 直下に置き、描画から外している（`pageInput/tokyu/body/overLineSVG.svg:280`, `platform.svg:147`）。
- `id` 属性に特別扱いはない（Drawer 系の担当ファイルで `id` を読むのは defs の重複除外 `Drawer.js:309` だけ）。`header` 等の id で分岐するコードは無い。
- **lcdParts の値の網羅（Drawer 側）**: `group`, `static`, `textBox`, `text`, `numbering`, `arrange`, `slot`, `generate`, `mulShadow`（スキップ）。子の目印として使われる値: `groupArea`（GroupObj）, `funcArea`（関数定義）, `arrangeArea`（ArrangeObj, 担当外）, `slotArea`（SlotObj, 担当外）, `textArea`/`textLine`（TextBlockObj, 担当外）。

### 2.4 arrange / slot の内側での子の生成（参考・担当外）

arrange（および arrange 内の group）の子は Drawer ではなく `ArrangeObj._createChildObj` が作る（`ArrangeObj.js:63-130`）。ここで扱う `lcdParts` は **`arrange`, `slot`, `textBox`, `numbering`, `static`, `group` の6種だけ**。`text`（TextBlockObj）と `generate` は arrange 内では作られず、無視される（`ArrangeObj.js:79-122`）。SlotObj も同じ構造（`SlotObj.js:197-250`, 担当外）。

---

## 3. 関数機構（lcd-funcDef / funcArea / lcd-funcCall）

`load()` 時に1度だけ、DOM を直接書き換えて展開する（buildTree より前）。`Drawer.js:63-286`。

### 3.1 文法

```xml
<!-- 定義: ルート<svg>の直下に置く -->
<g lcd-funcDef="関数名">
  <rect lcdParts="funcArea" x=".." y=".." width=".." height=".." />  <!-- 基準枠（出力されない） -->
  <g lcdParts="group"> … 中身 … </g>                                   <!-- funcArea 以外の子ノードすべてが中身 -->
</g>

<!-- 呼び出し: どこに置いてもよい（任意の深さ） -->
<rect lcd-funcCall="関数名" x=".." y=".." width=".." height=".." 追加属性… />
```

| 要素/属性 | 規則 | 根拠 |
|---|---|---|
| `lcd-funcDef` | **ルート `<svg>` の直下の子だけ** が定義として収集される。収集後、定義の `<g>` は DOM から削除される（描画されない）。 | `Drawer.js:66-95` |
| `lcdParts="funcArea"` | 定義 `<g>` の **直下の子** から探す。複数あれば最後のものが使われる。`x,y,width,height` を `parseFloat`（未指定は0）。**funcArea が無い定義は登録されない**（定義 `<g>` 自体は削除される）ので、その関数の呼び出しは展開されない。 | `Drawer.js:73-95` |
| 中身 | funcArea 以外の直下の子ノード（テキストノード・コメントを含む）すべて。 | `Drawer.js:79-81` |
| `lcd-funcCall` | `querySelectorAll('[lcd-funcCall]')` で探すので任意の要素・任意の深さで有効（実例はすべて `<rect>`）。未定義の関数名はそのまま残る（`lcdParts` が無ければ描画されない）。 | `Drawer.js:119-122` |

### 3.2 展開処理

1. 呼び出し要素の `x,y,width,height` から倍率 `sx = width/funcArea.width`, `sy = height/funcArea.height`（funcArea の幅・高さが0以下なら1）、平行移動 `tx = x - areaX*sx`, `ty = y - areaY*sy` を計算（非均等スケール可）。`Drawer.js:124-134`
2. 中身の各ノードを `cloneNode(true)` し、要素なら `_scaleNode` で **座標属性を直接書き換え**（transform を足すのではない）。`Drawer.js:145-148`
3. 呼び出し要素の属性のうち `lcd-funcCall`, `x`, `y`, `width`, `height`, `fill` **以外のすべて**を、展開した **トップレベルの各クローン要素** に `setAttribute`（同名属性は上書き）。`Drawer.js:117,137-139,150-152`
4. ラッパー `<g>` を挟まず、呼び出し要素の位置にクローンを挿入し、呼び出し要素を削除。`Drawer.js:144-156`

コピーされる属性の例（実テンプレートで使われているもの）: `isDraw`, `filter`, `lcd-arg`, `argOrder`, `slotPoint`（`defaultLineSVG.svg:176,240-241`）。`id`, `class`, `style`, `transform`, `visible`, `lcdParts` もコピー対象（除外リストに無い）。

### 3.3 `_scaleNode` が書き換える属性

`Drawer.js:164-217`

| 要素 | 書き換える属性 | 書き換えない（注意） |
|---|---|---|
| `rect`, `image`, `foreignObject`, `use` | `x`,`y`（拡大＋移動）, `width`,`height`（拡大） | `rect` の `rx`,`ry` |
| `circle` | `cx`,`cy`, `r`×min(sx,sy) | |
| `ellipse` | `cx`,`cy`,`rx`,`ry` | |
| `line` | `x1`,`y1`,`x2`,`y2` | |
| `text`, `tspan` | `x`,`y`, `dx`,`dy`（拡大のみ） | `font-size` |
| `polygon`, `polyline` | `points` | |
| `path` | `d`（`_scalePath`。絶対コマンドは拡大＋移動、相対は拡大のみ。`A` の回転・フラグはそのまま） | |
| その他すべて | なし | `stroke-width`, `font-size`, `data-style` 内の数値, `lcd-kuruTop/Bottom`, `genfunc-params` 内の座標, `data-basePoint` など |

- 要素の `transform` が `translate(a,b)`（2引数）だけなら、その値を移動量に焼き込んで `transform` を削除し、子へ再帰する（`:168-174`）。
- それ以外の `transform`（`rotate` 等や1引数 `translate`）は、`transform="translate(tx,ty) scale(sx,sy) 元のtransform"` に書き換え、**その要素自身の座標属性も子も書き換えない**（`:175-178`）。
- 子要素へは再帰する（`<g>` 等）（`:214-216`）。

### 3.4 入れ子（関数から関数を呼ぶ）

- 全定義を集めた後、各定義の中身に含まれる呼び出しを先に展開し（`:102-108`）、最後に SVG 全体の呼び出しを展開する（`:111`）。
- `querySelectorAll` は呼び出し時点のスナップショットなので、**展開で新たに挿入された呼び出しは再展開されない**。定義の処理順は文書順（`Object.values` の挿入順）。このため、
  - 2段（A が B を呼ぶ。B は呼び出しを含まない）は確実に動く（tokyu の `stationInfo`→`stationContent` がこの形: `defaultLineSVG.svg:236-246`）。
  - 3段以上は、呼ばれる側が呼ぶ側より **前に** 定義されているときだけ全段展開される（コードからの読み取り。実行確認はしていない）。
  - 自己再帰は1段だけ展開され、無限ループにはならない。

### 3.5 lcd-arg / argOrder / `$引数`（担当外ファイルの機能。関数機構と組で使われるため要点のみ）

- `lcd-arg` は funcCall 自体の機能ではない。funcCall から展開先へ **ただの属性としてコピー** され、展開後の要素が arrange / slot（およびその内側の group）の **子** であるときに `ArrangeObj` / `SlotObj` が解釈する（`ArrangeObj.js:184-211`, `SlotObj.js:121-134,299-314`）。
- 子要素の書式: `lcd-arg="引数名:参照パス"`（コロン1個。コロンが無ければ無視）。参照パスは **式ではなく生の変数パス**。解決順: ①親 arrange の `lcd-arg` で登録済みの名前 → ②`$` で始まれば引数（args）から → ③drawParams から（ドット・ブラケット記法）。結果が配列なら要素数だけ子を複製し、各複製の args に `{引数名: 要素}` を追加（`ArrangeObj.js:186-208`）。
- `argOrder="1"` のときだけ配列を逆順で展開（`ArrangeObj.js:202`）。他の値は無視。
- arrange 自身の `lcd-arg="パス1, パス2"`（カンマ区切り、コロンなし）は、配列の drawParams をそのパス文字列をキーとして登録する（`ArrangeObj.js:40-48`）。
- 複製ごとに `isDraw` は複製の args で評価される（`ArrangeObj.js:65-69`）。
- **Drawer 経路（arrange/slot の外）では `lcd-arg` は読まれない**。`$引数` も解決されない（常に undefined）。
- 詳細（slotPoint, argDirection 等）は担当外。

---

## 4. 全要素共通の属性

「読むクラス」の LcdPartsObj は全オブジェクト（GroupObj / StaticObj / GenerateObj / TextBoxObj / ArrangeObj 等）の基底クラス。

### 4.1 属性一覧

| 属性名 | 対象要素/lcdParts | 型 | 既定値 | 変数・式の可否と形式 | 意味 | 根拠（ファイル:行） |
|---|---|---|---|---|---|---|
| `lcdParts` | 全要素 | 列挙文字列 | なし（=描画しない） | 不可（固定文字列） | 部品の種類。§2.3 | `Drawer.js:394-514` |
| `isDraw` | lcdParts を持つ要素（Drawer経路・arrange/slot経路とも） | 論理式 | なし（=描く） | **式**（ExprParser.eval）。Drawer経路は `$引数` 不可、arrange/slot内は `$引数` 可。ブラケット記法可 | `draw()` のたびにツリー構築時に評価。偽なら要素と子孫を作らない（arrange 内では配置にも参加しない）。`langChange` では再評価されない | `Drawer.js:388-392`, `ArrangeObj.js:65-69` |
| `visible` | lcdParts を持つ要素。さらに **static の子孫要素**（lcdParts 不要） | 論理式 | なし（=表示） | **式**（ExprParser.eval）。解決関数は経路で異なる（§5.3） | `getElement` と `langChange` で評価。偽なら要素は作られたまま `style.visibility="hidden"`（arrange 内の配置スペースは残る）。langChange 時はアニメーション付きで切り替え | `LcdPartsObj.js:15,82-101`, `GroupObj.js:134-139`, `StaticObj.js:104-120,131-138`, `GenerateObj.js:72-74`, `ArrangeObj.js:62,124-128` |
| `lcd-animType` | lcdParts を持つ要素 | 列挙: `kuru` / `fade` / `nothing` | `nothing` | 不可 | `langChange` で visible が変化したときの遷移アニメーション。§8 | `LcdPartsObj.js:19,96-98`, `Animator.js:298-370` |
| `lcd-kuruTop` | 同上 | 数値 | 要素の `y`（GroupObj は groupArea の y、static は自身の `y` 属性、無ければ0） | 不可（parseFloat） | `kuru` の出現時の変形の基準Y座標（transform-origin の y） | `LcdPartsObj.js:20-23,93`, `GroupObj.js:14-15,42`, `StaticObj.js:13-14` |
| `lcd-kuruBottom` | 同上 | 数値 | `y + height` | 不可 | `kuru` の消失時の基準Y座標 | `LcdPartsObj.js:21-23,94` |
| `transform` | lcdParts を持つ要素 | SVG transform 文字列 | なし | 不可（そのまま使用） | `getElement` の出力をラッパー `<g transform="...">` で包む。GroupObj の `lcd-fitDir` は `rotate(角度, cx, cy)`（3引数）をここから読む | `LcdPartsObj.js:42,74-80`, `GroupObj.js:73-78,93` |
| `filter` | GObj 系（`group`, `arrange`, `slot`） | `url(#id)` | なし | 不可 | 子を内側の `<g filter>` に入れ、`lcd-noFilter` の子をその外に置く分割描画。§6.3。static では単なる SVG 属性として複製に残る | `GObj.js:9,17-30` |
| `lcd-noFilter` | GObj 系の子になる要素 | `"true"` のみ真 | false | 不可 | 親（祖先）の filter の外に配置する | `LcdPartsObj.js:38`, `GObj.js:84-92` |
| `noFilterZ` | `lcd-noFilter="true"` の要素 | `up` / `down` | `up` | 不可 | フィルター外に出した要素を filter 付き `<g>` の前面（up）か背面（down）に置く。**arrange/slot の sink 経由のときだけ有効**（§6.3） | `LcdPartsObj.js:40`, `GObj.js:42-51` |
| `arrangeDirection` | GObj 系 | 整数 0/1 | 0 | 不可（parseInt） | 1 で配置順を反転（使うのは ArrangeObj/SlotObj。担当外） | `GObj.js:11-12` |
| `lcd-color` | `static`, `group`, `textBox`(担当外) ほか | 色 | なし | **生の変数パス**（`#`/`rgb(`/`rgba(`/`hsl(`/`hsla(`/`url(` で始まる値はリテラル、`$` 始まりは引数、他は drawParams パス）。`#{}` は不可。式は不可 | 図形の `fill` を上書き。§7.1, §6.2 | `StaticObj.js:21-36,51-58`, `Drawer.js:403-411` |
| `shadowId` | `group`, `static`, `textBox`, `arrange`, `slot`（＋ mulShadow 自身の識別子） | カンマ区切りの ID 列 | なし | 不可 | 乗算影（mulShadow）を適用。group に付けると子孫へ伝播。処理本体は MulShadowUtil（担当外） | `Drawer.js:420-428,441-446,451-456,467-470`, `MulShadowUtil.js:210-216` |
| `lcd-verAlign` | 全オブジェクト | 文字列 | `top` | 不可 | 配置用（使用側は arrange 等。担当外） | `LcdPartsObj.js:16` |
| `lcd-holAlign` | 同上 | 文字列 | `left` | 不可 | 同上（担当外） | `LcdPartsObj.js:30` |
| `lcd-flex` | 同上 | `"true"` | false | 不可 | 同上（担当外） | `LcdPartsObj.js:31` |
| `lcd-margin` | 同上 | 数値 | 0 | 不可 | 同上（担当外） | `LcdPartsObj.js:32` |
| `lcd-minComRatio` | 同上 | 数値 | 0 | 不可 | 同上（担当外） | `LcdPartsObj.js:33-34` |
| `lcd-fitX` / `lcd-fitY` | 同上 | `"true"` | false | 不可 | 同上（担当外） | `LcdPartsObj.js:35-36` |
| `lcd-fitDir` | group（groupArea あり）の **直接の子オブジェクト** | `screenY` / `localY` / `localX` | `screenY` | 不可 | 親 group の非均等圧縮を回転前の座標系で行う。§6.1 | `LcdPartsObj.js:46`, `GroupObj.js:84-123` |
| `y`, `height`（`<g>` に付けた場合） | `group` | 数値 | 0 | 不可 | GroupObj の kuru 既定値計算にのみ使う（groupArea があればそちら優先） | `GroupObj.js:14-15` |
| `lcd-funcDef` / `lcd-funcCall` | §3 | 文字列 | — | 不可 | 関数定義／呼び出し | `Drawer.js:67,117-120` |
| `lang` | textBox / text 系 | — | — | — | **担当外**（`TextBoxObj.js:70`, `TextBlockObj.js:34`, `TextDrawer.js:23,58` が読む） | — |
| `lcd-arg`, `argOrder` | arrange/slot の子 | — | — | 生の変数パス | **担当外**（§3.5 に要点） | `ArrangeObj.js:40,186,202` |
| `visibility`（SVG 標準属性） | — | — | — | — | **エンジンは読まない**。static の複製にはそのまま残る（`style.visibility` の方が優先される）。group に付けても出力 `<g>` に引き継がれない（§9） | 該当コードなし |
| `data-basePoint` | — | — | — | — | **Drawer エンジン（`public/Drawer/src`）では一切読まれない**。テンプレートには残っている（`defaultLineSVG.svg:83,97,298` 等）。参照があるのは旧モジュール `public/js/functinons.js`, `public/jsMojules/body/DefaultLineDrawer.js`（調査範囲外） | grep 結果 |
| `id` | 全要素 | — | — | — | 特別扱いなし。static は複製なので出力に残る。group の id は出力に残らない | `Drawer.js:309` のみ |

### 4.2 isDraw と visible の違い

| | `isDraw` | `visible` |
|---|---|---|
| 評価のタイミング | `draw()` ごとのツリー構築時（1回） | `getElement()`（draw 内）と `langChange()` |
| 偽のとき | オブジェクトを作らない。DOM に出ない。arrange では配置に参加しない | オブジェクトも DOM も作る。`style.visibility = "hidden"`。arrange でも配置スペースを取る（`ArrangeObj.js:62` のコメント「visible属性は配置・生成に影響しない」） |
| langChange | 再評価しない | 再評価し、`lcd-animType` に従いアニメーション |
| static の子孫 | **評価されない**（子孫の isDraw は無視） | 子孫の `visible` も評価される（ただしアニメーションなしで即時切替） |
| `$引数` | arrange/slot 内なら可 | arrange/slot 内なら可 |
| ブラケット `[0]` | 可（`makeResolveValue`） | arrange/slot 内は可。**Drawer 経路（arrange 外）は不可**（§5.3） |

使い分けの実例: tokyu テンプレートは言語で切り替える要素に `visible="langId &lt;= 1"`、ページ状態で出し分ける要素に `isDraw` を使っている（`defaultLineSVG.svg` 末尾のフッター部分）。

---

## 5. 式・変数の文法

### 5.1 ExprParser.eval（論理式）— `isDraw`, `visible` で使用

`ExprParser.js:7-152`

**字句**（`tokenize`, `:7-64`）

| トークン | 書き方 | 備考 |
|---|---|---|
| 空白 | 半角スペース `' '` のみ | タブ・改行は空白扱いされない（XML の属性値正規化で属性値中の改行・タブはスペースになる） |
| `and` / `or` | 小文字。直後が空白・`)`・文字列末尾のときだけキーワード | `and(` は識別子扱いになる |
| `!=` `!` `(` `)` `==` `<=` `>=` `<` `>` | | XML 内では `<` を `&lt;` に、`>` は `&gt;` にしてもよい（実例 `langId &lt;= 1`） |
| `+` `-` `*` `/` | | eval では演算できない（下記） |
| 数値 | 上記の区切り文字まで読んだ語が `Number()` で数値になれば NUMBER | `1.5`, `0x10`, `1e3` も数値。`-1` は MINUS と 1 に分かれる |
| 識別子 | 空白, `(`, `)`, `!`, `==`, `+`, `-`, `*`, `/`, `<`, `>` 以外の連続 | `.`, `[`, `]`, `$`, `#`, `_`, 単独の `=`, 日本語も識別子の一部になる |

**構文**（`:74-149`）

```
orExpr     = andExpr ( 'or' andExpr )*
andExpr    = notExpr ( 'and' notExpr )*
notExpr    = '!' notExpr | primary
primary    = '(' orExpr ')' | comparison
comparison = value ( ('=='|'!='|'<'|'>'|'<='|'>=') value )?
value      = NUMBER | IDENT          （それ以外のトークンなら undefined）
```

- 優先順位: `( )` > 比較 > `!` > `and` > `or`。**`!` は比較式全体にかかる**（`!a == b` は `!(a == b)`）。
- 比較: 両辺が `Number()` で数値になり、かつ `String(値) !== ''` なら数値比較、そうでなければ `String(値 ?? '')` の文字列比較（`:120-138`）。`true == 1` は真。
- 比較なしの値は JavaScript の真偽（`!!値`）。空配列 `[]` や文字列 `"0"` は **真**、`0`・`""`・undefined は偽。
- **文字列リテラルは無い**。識別子は必ず変数として解決されるので、`page == defaultLineSVG.svg` のような比較は右辺が undefined（空文字）になる。数値・`true`/`false` 以外の定数とは比較できない。
- **負の数リテラルは書けない**（`x == -1` は右辺が undefined になる）。
- **四則演算は eval では使えない**（`a + 1 == 2` は `!!a` と評価され、残りのトークンは黙って無視される）。
- 構文エラーは例外にならず、読めたところまでの結果を返す（余ったトークンは無視、閉じ括弧不足も許容）。

### 5.2 ExprParser.evalNumber（算術式）

`ExprParser.js:157-206`。`+ - * /`、括弧、単項マイナス、数値、識別子（`Number(解決値)`）。0 除算は NaN。比較・論理演算は無い。使用箇所は `slotNum` / `slotPoint`（`SlotObj.js:22-26,62-63`。**担当外**）。

### 5.3 変数（識別子）の解決関数 — 経路で3種類ある

| 解決関数 | 使われる場所 | `true`/`false` | 数値 | ドット `a.b` | ブラケット `a[0]` | `.length` | `$引数` |
|---|---|---|---|---|---|---|---|
| `Drawer._resolveValue`（`Drawer.js:526-541`） | Drawer 経路（arrange/slot の外）の `visible`（`draw` の ctx, `:331-332`） | ○ | ○ | ○ | **×**（`split('.')` のみ） | ○（配列・文字列の `length` プロパティを辿るため） | **×**（`drawParams["$x"]` を探して undefined） |
| `LcdPartsObj.makeResolveValue(drawParams, args)`（`LcdPartsObj.js:156-168`） | 全経路の `isDraw`（Drawer 経路は args={}）、arrange/slot 内の `visible`（`ArrangeObj.js:126`）、`slotNum` 等 | ○ | ○ | ○ | ○（`_expandKeys`: `a.b[0].c` → `[a,b,0,c]`） | ○ | ○（args から。Drawer 経路では常に undefined） |
| `resolveTemplate`（`LcdPartsObj.js:143-153`） | `#{...}` テンプレート | — | — | ○ | ○ | ○ | ○ |

### 5.4 `#{...}` テンプレート

`LcdPartsObj.resolveTemplate`（`LcdPartsObj.js:143-153`）: 文字列中の `#{パス}` を置換。`$` で始まれば args、それ以外は drawParams（ドット・ブラケット記法）。値が null/undefined なら空文字。**式は書けない**（`#{a + 1}` は不可）。
使用箇所: `lcdText`（TextBoxObj / TextBlockObj）、numbering の `lcd-numKey`, `symbolText`, `numberText`, `lineColor`, `outlineWidth`（NumIconObj。いずれも**担当外**）、`genfunc-params` の文字列値（GenerateObj。§7.3）。

### 5.5 属性ごとの書式まとめ

| 書式 | 属性 |
|---|---|
| 論理式（ExprParser.eval） | `isDraw`, `visible` |
| 算術式（evalNumber） | `slotNum`, `slotPoint`（担当外） |
| `#{}` テンプレート | `lcdText`, `lcd-numKey`, `symbolText`, `numberText`, `lineColor`, `outlineWidth`（以上担当外）, `genfunc-params` 内の文字列 |
| 生の変数パス（または色リテラル） | `lcd-color` |
| 生の変数パス | `lcd-arg`（子: `名前:パス`、arrange: `パス, パス`）（担当外） |
| 固定値のみ | 上記以外すべて（`transform`, `filter`, `lcd-animType`, `lcd-kuruTop` 等） |

---

## 6. group / groupArea

### 6.1 GroupObj（`lcdParts="group"` とルート／入れ子 `<svg>`）

`GroupObj.js:1-185`

| 属性・子 | 型 | 既定値 | 意味 | 根拠 |
|---|---|---|---|---|
| 子 `lcdParts="groupArea"`（`<g>` の直下のみ） | rect の `x,y,width,height` | なし | グループの基準枠。出力されない（Drawer では lcdParts 不明として null） | `GroupObj.js:30-46` |
| `lcd-color` | §4.1 | なし | 配下の図形に fill を適用（§6.2） | `Drawer.js:402-412` |
| `shadowId` | §4.1 | なし | 子孫に影を伝播 | `Drawer.js:420-428` |
| `filter`, `lcd-noFilter`, `noFilterZ`, `transform`, `visible`, `isDraw`, `lcd-animType`, `lcd-kuruTop/Bottom`, `lcd-fitDir`, `y`, `height` | §4.1 | | | |

**groupArea と圧縮（fit）**

- groupArea があると `x,y` = groupArea の左上、`realWidth/realHeight` = groupArea の大きさ（`:35-45`）。これが arrange/slot に報告されるサイズ（`getRealSize`）。
- `setSize(w,h)` で `sx = w/自然幅`, `sy = h/自然高さ` を決める（`:61-70`）。groupArea が無い、または幅・高さが0なら何もしない。
- `getElement` で `<g transform="translate(x - areaX*sx, y - areaY*sy) scale(sx, sy)">` として配下をまとめて拡大縮小・移動する（`:145-150`）。子の属性は書き換えない。
- **Drawer 経路（arrange/slot の外）では setSize も setCoordinate も呼ばれないため、groupArea は実質効果がない**（transform は `translate(0,0) scale(1,1)`）。圧縮・移動が起こるのは親が arrange/slot のとき（担当外側が `setSize`/`setCoordinate` を呼ぶ）。
- groupArea なしの group はサイズ 0×0 を報告する（`:55-57`）。

**lcd-fitDir**（`:84-123`）

- 条件: 親 group が groupArea を持ち `sx ≠ sy`、子の `lcd-fitDir` が `localX`/`localY`、かつ子の `transform` に `rotate(角度, cx, cy)`（3引数）が含まれる。
- 回転後の外接矩形の高さが従来（screenY）と同じになるよう子の幅（localX）または高さ（localY）の倍率を解き、`child.setSize(w*kx, h*ky)` で子自身を縮める。さらにラッパー `<g transform="scale(1/sx,1/sy) translate(cx(sx-1), cy(sy-1))">` で親のスケールを打ち消す。
- 解が0以下なら `console.warn` して screenY にフォールバック。
- 実例: 回転した駅名英字の textBox（`defaultLineSVG.svg:271`, `overLineSVG.svg:249`）。

### 6.2 group の lcd-color

- Drawer 経路: `lcd-color` を解決（配列なら先頭）し、色があれば `<g>` を **複製して** 配下の図形（`rect, circle, ellipse, polygon, polyline, line, path`）の `fill` を書き換え、その複製から子を作る。内側の要素が自分の `lcd-color` を持つと、そこから下はその色が優先（`StaticObj._applyColorToDOM`, `StaticObj.js:85-101`）。`text`, `image`, `use` には適用されない。args は渡されない（`Drawer.js:405,409`）。
- arrange 内: 色の優先順位 明示的 colorOverride > 自身の `lcd-color` > 親から継承。`lcd-color` が配列でかつ groupArea があれば、色ごとに group を複製して並べる（`ArrangeObj.js:97-121,163-182`。担当外）。

### 6.3 filter の分割描画（GObj）

- `filter` を持つ GObj は、出力 `<g>` 自体には filter を付けず、内側に `<g filter="...">`（filteredG）を作って通常の子をそこへ入れる。filteredG は最後に出力 `<g>` の **先頭** に挿入される（`GObj.js:17-30`）。
- 子の振り分け（`GObj.js:84-92`）: ① `lcd-noFilter="true"` かつ ctx に `noFilterSink` がある → sink へ（祖先 arrange/slot の filter の外まで浮上）② filteredG があり noFilter でない → filteredG へ ③それ以外 → 出力 `<g>` へ直接。
- **GroupObj は自分では sink を開かない**（`_openSink` を呼ばない。呼ぶのは ArrangeObj/SlotObj 側）。GroupObj は transform（groupArea）がある場合のみ、子が sink に送った要素を `transform` 付き `<g>` で包み直して親 sink に転送する（`GObj.js:57-78`, `GroupObj.js:157,174`）。
- したがって group 単独の filter では、noFilter の子は filteredG の後ろ（＝前面）に置かれ、`noFilterZ` は効かない。

### 6.4 GroupObj の出力

`<g style="visibility:…" [transform=groupArea由来]>` [filteredG] 子… `</g>`、`transform` 属性があれば外側にもう1枚 `<g transform>`（`GroupObj.js:137-175`）。
**元の `<g>` のその他の属性（`id`, `class`, `style`, `opacity`, `clip-path`, `mask`, `visibility` 等）は出力に引き継がれない。** ルート／入れ子 `<svg>` の `viewBox`, `x`, `y`, `width`, `height` も同様に失われる。

---

## 7. static / generate

### 7.1 StaticObj（`lcdParts="static"`）

`StaticObj.js:1-150`

| 項目 | 動作 | 根拠 |
|---|---|---|
| 出力 | 要素を `cloneNode(true)` した複製（**全属性・全子孫そのまま**。`id`, `style`, `filter`, SMIL の `<animate>` 等も残る）。`transform` 属性があれば外側にラッパー `<g transform>` も付く（§9 の注意参照） | `StaticObj.js:10,124-142` |
| 対象要素 | 任意（tagName の制限なし） | — |
| 子孫の lcdParts | 無視（子孫はオブジェクト化されない）。子孫の `isDraw` も無視 | — |
| 子孫の `visible` | 自身が `<g>` のときだけ、子孫の `visible` を収集して `style.visibility` を切り替える（アニメーションなし） | `StaticObj.js:17-19,104-120` |
| `lcd-color` | 解決値（配列なら先頭）を fill に。自身が `<g>` なら配下の図形（rect, circle, ellipse, polygon, polyline, line, path）すべてに、`<g>` 以外なら自分自身に `fill` を設定。`lcd-color` が無く親からの colorOverride（arrange 経路）があればそれを使う | `StaticObj.js:21-36,62-81` |
| サイズ | `getRealSize`/`setSize` は常に 0×0（arrange での大きさは0。拡大縮小したいなら groupArea 付き group で包む） | `StaticObj.js:40-47` |
| 影 | `shadowId`（自身 → 無ければ親 group から伝播）で `MulShadowUtil.applyMulShadow` | `Drawer.js:441-446` |
| langChange | 子孫 visible を即時再評価 → 自身の visible をアニメーション | `StaticObj.js:145-149` |

**`<image>` を static で置いた場合（固定画像表示の新規実装に向けて）**

- Drawer.js で `image` を特別に扱う箇所は `_scaleNode` の1か所だけ（funcCall 展開時に `x,y,width,height` を拡大縮小する。`Drawer.js:189-190`）。buildTree / StaticObj には `image` 専用の処理は無い。
- `<image lcdParts="static" href="..." x y width height>` はそのまま複製されて出力される（`href`/`xlink:href` も保持）。`visible`, `isDraw`, `transform`, `lcd-animType` も他の static と同様に効く。
- `lcd-color` を付けると `<image>` に `fill` が付くだけで見た目は変わらない（`StaticObj.js:66-67`）。
- `<g lcdParts="static">` の中の `<image>` は lcd-color の対象外（SHAPE_TAGS に含まれない）。
- 注意: 出力は表示用HTML文書の中に挿入されるため、相対パスの `href` はテンプレートSVGファイルの場所ではなく **表示しているHTMLページのURL** を基準に解決される（DOM の標準動作。エンジン側に href を書き換える処理は無い）。tokyu の参考画像は `../../../imgs/...` のようにSVGファイル基準で書かれているが、lcdParts なしで描画されていないため問題が表面化していない。
- 画像の読み込み完了を待つ仕組みは無い（`draw()` は同期で返る）。

### 7.2 GenerateObj（`lcdParts="generate"`）

`GenerateObj.js:1-86`

| 属性 | 型 | 既定値 | 変数・式 | 意味 | 根拠 |
|---|---|---|---|---|---|
| `genfunc` | 文字列 | なし | 不可 | 生成関数名。`GENERATORS` のキー: `rail`, `platform`, `train`（`generators.js:280-321`）。無ければ warn して何も描かない | `GenerateObj.js:11-16` |
| `genfunc-params` | JSON 文字列 | `{}` | 文字列値の中で `#{パス}`（§7.3） | 生成関数の引数。JSON として読めなければ warn して何も描かない | `GenerateObj.js:17-23` |
| `visible`, `transform`, `isDraw`, `lcd-animType`, `lcd-kuruTop/Bottom` | §4.1 | | | 共通 | `GenerateObj.js:66-82` |

- 生成関数の戻り値（画面座標で描かれた `<g>`）を **そのまま** 出力する。拡大縮小・移動はしない（`:2-3`）。生成関数には `{ textDrawer }` が渡される（`:25`）。
- 生成関数が例外を投げたら warn して何も描かない（`:24-29`）。
- `draw()` の始めに前回分の `cleanup()`（戻り値の `__cleanup` 関数）を呼ぶ（`Drawer.js:326`, `GenerateObj.js:60-62`）。
- langChange では作り直さず visible だけ反映（`:80-82`）。
- **Drawer 経路でのみ生成される**（arrange/slot の中では作られない。§2.4）。
- 生成関数それぞれの引数の仕様は担当外（`src/generators/*`）。

### 7.3 genfunc-params の展開規則（`GenerateObj.expandParams`, `:36-57`）

- 文字列の値全体が `#{パス}` 1つ → drawParams の値を **型を保ったまま** 渡す（配列・オブジェクト・数値も可）。参照先が undefined ならそのキーを省く（＝生成関数の既定値を使う）。
- それ以外で `#{` を含む文字列 → `resolveTemplate` で文字列に埋め込む。
- 配列・オブジェクト → 再帰的に同じ規則。
- `$引数` は使えない（args は常に `{}`）。

---

## 8. アニメーション（lcd-animType と langChange）

### 8.1 langChange の流れ

1. `Drawer.langChange(newLangId, transTime, gapTime)` が `this._drawParams.langId = newLangId` と **呼び出し側の drawParams オブジェクトを直接書き換える**（`Drawer.js:519-523`）。
2. ボディのルート → ヘッダーのルートの順に `langChange(transTime, gapTime)` を伝播。GroupObj は自分 → 子の順（`GroupObj.js:179-184`）。
3. 各オブジェクトの `_applyVisibleAnim`（`LcdPartsObj.js:89-101`）: `visible` 属性が無ければ何もしない。visible を再評価し、前回値と変わったときだけ `window.lcdAnimator.applyAppear` / `applyDisappear` を呼ぶ。
4. 解決関数は構築時のものを使う。drawParams は参照なので langId の変更に追従する（`ArrangeObj.js:124-126` のコメント）。
5. `isDraw` は再評価されない。言語以外の値が変わった場合は `draw()` を呼び直す運用（`index.html:278-305`）。
6. 単位: `transTime`, `gapTime` はミリ秒。`index.html` では 500ms / 0ms（`:268-269`）。

### 8.2 lcd-animType の値（LcdAnimator, `Animator.js:257-370`）

| 値 | 出現（appear） | 消失（disappear） |
|---|---|---|
| `nothing`（既定） | 一旦 `visibility:hidden` にし、`gapTime + transTime` 後に `visible` に切替 | `gapTime + transTime` 後に `hidden` に切替 |
| `kuru` | `transform-origin: 0 kuruTop`, `scaleY(0)`, `opacity 0` から、`gapTime` 後に `lcd-kuru-in`（scaleY 0→1, opacity 0→1, `transTime`, linear） | 即座に `transform-origin: 0 kuruBottom` で `lcd-kuru-out`（scaleY 1→0, opacity 1→0）。終了後 `hidden` |
| `fade` | `opacity 0` から `gapTime` 後に `lcd-fade-in` | 即座に `lcd-fade-out`。終了後 `hidden` |
| 上記以外の文字列 | `fade` と同じ動作（`else` 分岐） | 同左 |

- アニメーション開始前に、同じ要素の進行中タイマー・アニメーションを取り消す（`_cancel`, `:289-295`）。
- 出現は `gapTime` 遅延、消失は即時開始（消失が終わったころに出現が始まる想定）。
- `@keyframes` は `LcdAnimator` 生成時に `document.head` へ1回だけ注入（`:263-286`）。
- 対象要素（`_domEl`）: GroupObj は出力 `<g>`、StaticObj/GenerateObj は複製ノード本体（`transform` ラッパーの内側）。
- `Animator` クラス（`createKurukuruSVG` / `createFadeSVG` / `createStepSVG`, `:1-253`）は Drawer エンジンからは使われていない（呼び出しは旧モジュール `public/jsMojules/*` のみ）。

---

## 9. 不明点・注意（コードと文書の食い違い・バグらしき挙動）

### 9.1 バグの可能性がある挙動（コードを読んだ結果。実行して確かめてはいない）

1. **`index.html` の `load()` 呼び出しが現行の引数と合っていない**: `Drawer.load` は6引数 `(drawParams, iconList, numIconPresets, iconPresets, headerSVG, bodySVGMap)`（`Drawer.js:13`）だが、`index.html:254` は5引数 `(drawParams, iconList, numIconPresets, headerSVG, bodySVGMap)` で呼んでいる。さらに `index.html` は `IconDrawer.js` を読み込んでいない（`:108-130`）ため `new IconDrawer` で失敗するはず。正しい呼び方は `public/LcdSimulator/src/LcdSimulator.js:31-38` と `public/display.html`（`IconDrawer.js` を読み込んでいる。`display.html:40`）。`manuals/API.md:11,20` も古い5引数のまま。
2. **static の `transform` が二重にかかる**: StaticObj の複製ノードは元の `transform` 属性を持ったまま、さらに `_wrapTransform` で同じ `transform` のラッパー `<g>` に包まれる（`StaticObj.js:10,141`, `LcdPartsObj.js:42,74-80`）。tokyu テンプレートには static 自身に `transform` を付けた例が無いため表面化していないと思われる。
3. **kuru アニメーションと SVG の transform**: kuru は CSS の `transform` を対象要素に設定する（`Animator.js:315-316,328`）。CSS transform は SVG の `transform` 属性より優先されるため、groupArea で `transform` が付いた group の出力 `<g>` や、`transform` を持つ static 複製に kuru をかけると、アニメーション中は元の位置・倍率が失われると考えられる。
4. **sink 経由で浮上した noFilter 要素は group の visible と transform 属性を引き継がない**: GroupObj は `visible` を出力 `<g>` の `style.visibility` で表すが、sink に送られた子はその `<g>` の外に出る。`_proxyChildSink` が包むのは groupArea 由来の transform だけで、group 自身の `transform` 属性（`_wrapTransform` 側）は付かない（`GObj.js:57-78`, `GroupObj.js:157-175`）。
5. **`shadowId=""` の扱いが経路で違う**: arrange 経路では空文字で「影を無効化」（`ArrangeObj.js:153-161`）だが、Drawer 経路では空文字は偽なので親から伝播した影がそのまま付く（`Drawer.js:441-443,451-453`）。group の `shadowId=""` も Drawer 経路では無視（`:423-427`）。
6. **static `<g>` の lcd-color は内側の lcd-color を無視**: `StaticObj._applyColorToShapes` は配下の図形を一律に塗る（`StaticObj.js:72-81`）。一方 group の lcd-color（`_applyColorToDOM`）は内側優先。挙動が統一されていない。
7. **`lcd-color` に色名は使えない**: `white`, `red`, `none` などはリテラル判定（`#`, `rgb(`, `rgba(`, `hsl(`, `hsla(`, `url(`）に当たらず drawParams のパスとして解決され、undefined なら色が付かない（`StaticObj.js:55-57`）。
8. **Drawer 経路の visible はブラケット記法と `$引数` を解決できない**（`Drawer._resolveValue`, `Drawer.js:526-541`）。同じ式が isDraw（`makeResolveValue`）では解決できるので、同じ式でも属性によって結果が変わりうる。
9. **lcd-fitDir の localX/localY を static の子に付けると、はみ出す可能性**: GroupObj は `child.setSize()` で縮めた前提で親のスケールを打ち消すが、StaticObj の setSize は何もしない（`GroupObj.js:116-120`, `StaticObj.js:45-47`）。
10. **funcCall 展開で copy される属性**: `id` も各トップレベル複製にコピーされる（重複 id になりうる）。呼び出し要素の `transform` は、`_scaleNode` が組み立てた中身側の transform を **上書き** する（`Drawer.js:148-152`）。呼び出し要素に `lcdParts` を付けると中身の lcdParts を上書きする。
11. **`_scalePath` の制限**: パス先頭の小文字 `m`（SVG 仕様では最初の座標は絶対扱い）を相対として扱うため移動量が加算されない。円弧のフラグを区切りなしで書いた形（例 `a10 10 0 01 5 5`）は数値の切り出しを誤る（`Drawer.js:222-283`）。
12. **関数の入れ子の深さ**: 3段以上は定義の順序に依存する（§3.4）。
13. **入れ子の `<svg>` 要素は group 扱い**で、`viewBox`/`x`/`y`/`width`/`height` は失われる（`Drawer.js:397`, `GroupObj.js:137-175`）。
14. `_collectDefs` は各SVGで最初の `<defs>` だけを見る。2つ目以降の `<defs>` や、`<g>` の中の `<defs>`（static の中でない場合）は出力されない（`Drawer.js:306`）。
15. ExprParser は構文エラーを黙って無視する（§5.1）。エディタ側で検証を持つ必要がある。

### 9.2 文書（doc/, manuals/）と実装の食い違い

| 文書の記述 | 実装 |
|---|---|
| `doc/lcdParts.md:192` 「visible が false の要素は子孫も含めて出力に追加されない」 | 出力される（`visibility:hidden`）。出力されないのは `isDraw` |
| `doc/lcdParts.md:196-218` 演算子は `!`, `==`, `and`, `or`, `()` のみ、優先順位 `!` > `==` | `!=`, `<`, `>`, `<=`, `>=` もある。`!` は比較式全体にかかる（比較の方が強い） |
| `doc/lcdParts.md:14` `numberingIcon` | 実装の値は `numbering`（`Drawer.js:461`） |
| `doc/lcdParts.md:21` 「lcdParts を持たない要素はスキップ。必要なら group を付与」 | 一致。ただし static の子孫は lcdParts なしでも出力される点が書かれていない |
| `doc/lcdParts.md:53` group のパラメータは visible のみ | groupArea, lcd-color, shadowId, filter, transform, lcd-fitDir 等がある |
| `doc/lcdParts.md:16,45` の表に `slot`, `text`, `mulShadow`, `funcArea` 等が無い | 実装にはある |
| `doc/lcdPartsObjectSpec.md:89-105` 子に `lcd-arg="$a"` と書くと複製、「`$引数名` はすべての属性値で置換対象」 | 実装の子の書式は `lcd-arg="名前:パス"`（コロン必須）。`$` が解決されるのは `makeResolveValue`/`resolveTemplate`/`_resolveLcdColor`/lcd-arg のパスを使う属性だけで、任意の属性の文字列置換ではない |
| `manuals/API.md:11,20` `load(drawParams, iconList, numIconPresets, headerSVG, bodySVGMap)` | 6引数（`iconPresets` が4番目） |

### 9.3 不明点

- `lang` 属性、`data-style`、`lcdText` の詳細、arrange/slot の配置規則、mulShadow の合成方法は担当外のため未調査。
- `data-basePoint` はエンジンでは未使用だが、テンプレート作者（または旧ツール）がどういう意図で付けているかはコードからは分からない。

---

## 10. 別アプリからエンジンを使う最小手順

### 10.1 読み込むスクリプト（順序。`public/display.html:37-60` が現行の正）

```html
<script src="Drawer/src/utility/Animator.js"></script>
<script src="Drawer/src/utility/TextDrawer.js"></script>
<script src="Drawer/src/utility/NumIconDrawer.js"></script>
<script src="Drawer/src/utility/IconDrawer.js"></script>   <!-- index.html には無いが必須 -->
<script src="Drawer/src/utility/ExprParser.js"></script>
<script src="Drawer/src/utility/MulShadowUtil.js"></script>
<script src="Drawer/src/objects/LcdPartsObj.js"></script>
<script src="Drawer/src/objects/GObj.js"></script>
<script src="Drawer/src/objects/StaticObj.js"></script>
<script src="Drawer/src/objects/GroupObj.js"></script>
<script src="Drawer/src/objects/TextBoxObj.js"></script>
<script src="Drawer/src/objects/TextBlockObj.js"></script>
<script src="Drawer/src/objects/ArrangeObj.js"></script>
<script src="Drawer/src/objects/SlotObj.js"></script>
<script src="Drawer/src/objects/GenerateObj.js"></script>
<script src="Drawer/src/generators/colorChanger.js"></script>
<script src="Drawer/src/generators/createRail.js"></script>
<script src="Drawer/src/generators/createPlatform.js"></script>
<script src="Drawer/src/generators/createTrain.js"></script>
<script src="Drawer/src/generators/TransferWidget.js"></script>
<script src="Drawer/src/generators/generators.js"></script>   <!-- 無くても GenerateObj は warn して空になるだけ -->
<script src="Drawer/src/objects/NumIconObj.js"></script>
<script src="Drawer/src/main/Drawer.js"></script>
```

すべてグローバルの `class` 宣言（モジュールではない）。

### 10.2 用意するデータ

| 引数 | 内容 | 例・入手元 |
|---|---|---|
| `drawParams` | 描画パラメータのオブジェクト。`page`（ボディのファイル名）と `langId` は Drawer 自身が参照。他はテンプレートの式・テンプレート文字列から参照される | `Drawer/drawParams.json`（仕様は `manuals/drawParamsSpec.md`。担当外） |
| `iconList` | アイコン辞書（TextDrawer 用）。本番は `settings.iconDict` | `Drawer/iconList.json`（デバッグ用） |
| `numIconPresets` | `{ キー: SVGElement }`。`/iconPresets/{キー}.svg` を DOMParser で読んだもの | キー一覧 `Drawer/numIconPresetKeys.json`（`N_tokyu` 等） |
| `iconPresets` | IconDrawer 用プリセット（担当外。`display.html` での作り方を要確認） | — |
| `headerSVG` | ヘッダーSVGの `documentElement`（DOMParser, `image/svg+xml`） | `pageInput/{種別}/header/headerSVG.svg` |
| `bodySVGMap` | `Map<ファイル名, SVGElement>` | `pageInput/{種別}/body/*.svg`、一覧は `Drawer/pageNameList.json` |

### 10.3 呼び出し

```js
window.lcdAnimator = new LcdAnimator();          // langChange で必須（グローバル参照: LcdPartsObj.js:96-98）
const drawer = new Drawer();
drawer.load(drawParams, iconList, numIconPresets, iconPresets, headerSVG, bodySVGMap); // SVG要素は書き換えられる
svgEl.setAttribute('viewBox', headerSVG.getAttribute('viewBox'));  // 出力に viewBox は含まれない
svgEl.replaceChildren(drawer.draw(drawParams));  // 描き直しは毎回 draw（ツリー全体を再構築）
drawer.langChange(1, 500, 0);                    // 言語だけ切替（drawParams.langId を書き換える）
drawer.setDebug(true);                            // 任意: arrange 境界を表示（次の draw から）
```

- `load()` は渡した SVG 要素を直接書き換える（funcDef 削除・funcCall 展開・`url(./defs.svg#id)`→`url(#id)` 置換。`Drawer.js:19-28,289-298`）。エディタで元テンプレートを保持したい場合は複製を渡す必要がある。
- フォント: `index.html:7-15` は Google Fonts の `BIZ UDGothic`（400/700）と `M PLUS 1`（100–900）、ローカルの `Overused Grotesk`（`/fonts/OverusedGrotesk-SemiBold.woff2`, 600）を読み込んでいる。実際にどのフォントが必要かはテンプレートの `data-style` の `fontFamily` 次第（担当外）。
- サーバー: SVG・JSON は `fetch` で読むため、`file://` ではなく HTTP で配信する必要がある（`index.html:202-251`）。
