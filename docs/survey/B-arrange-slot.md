# 調査B: arrange / slot（整列・スロット配置）と lcd-arg 複製

流用元 `trainLCD_claude/public/Drawer` のコードを正として、テンプレートSVGに書ける arrange 系・slot 系の要素と属性を洗い出した。
既存文書（`doc/lcdParts.md`、`doc/lcdPartsObjectSpec.md`、`doc/lcdPartsObj.txt`、`doc/QA.txt`）は補助として読み、食い違いは末尾の「不明点・注意」節にまとめた。

- 根拠のパスは `public/Drawer/` からの相対パス。行番号は調査時点のもの
- 主な根拠ファイル: `src/objects/ArrangeObj.js`、`src/objects/SlotObj.js`、`src/objects/LcdPartsObj.js`（共通フィールド）、`src/objects/GObj.js`（`<g>` 系の共通基底）、`src/main/Drawer.js`（トップレベルでの生成）、`src/utility/ExprParser.js`（式の評価）
- 実テンプレート例: `pageInput/tokyu/body/{defaultLineSVG,overLineSVG,platform,transfers,trainTypeChange}.svg`、`pageInput/tokyu/header/headerSVG.svg`

---

## 0. 変数・式の書式（この文書で使う分類）

属性によって、変数の書き方がまったく違う。エディタの入力欄はこの分類で作り分ける必要がある。

| 記号 | 書式 | 評価する関数 | 書ける内容 | 根拠 |
|---|---|---|---|---|
| **固定** | 数値・キーワードのリテラルのみ | `parseFloat` / `parseInt` / 文字列比較 | 変数は使えない | 各属性の行 |
| **論理式** | `isDraw="a == 1 and !b"` | `ExprParser.eval` | 識別子・数値、`! == != < > <= >=`、`and` `or`、括弧。**四則演算は使えない**（比較の左辺・右辺は識別子か数値1個） | `src/utility/ExprParser.js:68-152` |
| **数式** | `slotNum="a * 2 - 1"` | `ExprParser.evalNumber` | 識別子・数値、`+ - * /`、括弧、単項マイナス。比較・論理演算は使えない | `src/utility/ExprParser.js:157-206` |
| **生パス** | `defaultLine.sections` / `$section.color1` | `LcdPartsObj.resolveDrawParam` / `resolveArgToken` | 変数パス1個だけ。ドット記法と `[n]` に対応。`#{}` は付けない | `src/objects/LcdPartsObj.js:106-139` |
| **テンプレート** | `lcdText="#{$transfer.name}駅"` | `LcdPartsObj.resolveTemplate` | 任意の文字列の中に `#{パス}` を埋め込む | `src/objects/LcdPartsObj.js:143-153` |

論理式・数式の中の識別子は `LcdPartsObj.makeResolveValue` で解決する（`src/objects/LcdPartsObj.js:156-168`）。

- `true` / `false` はそのまま真偽値になる
- 数値として読めるものは数値になる
- `$` で始まるものは引数（args）、それ以外は drawParams を辿る
- パスの書き方はドット記法と `[n]` の組み合わせ（例: `$dispStation.name[0]`、`platform.transfers[0]`）。`.length` のような JS のプロパティもそのまま辿れる（実例: `$dispStation.name.length == 1`）

**識別子の区切り文字に関する注意**（`src/utility/ExprParser.js:49-53`）: 識別子は空白・`(` `)` `!` `==` `+ - * /` `< >` で切れる。そのため、変数名に `-` を含むものは式の中では参照できない。

---

## 1. lcdParts="arrange"（整列コンテナ）

### 1.1 構造

```xml
<g lcdParts="arrange" arrange-axis="x" arrange-interval="10" lcd-holAlign="center">
  <rect lcdParts="arrangeArea" x="100" y="400" width="1720" height="85" />
  <rect lcdParts="textBox" lcdText="#{a}から" lcd-fitX="true" x="100" y="400" width="1720" height="85" data-style='{...}' />
  <rect lcdParts="textBox" lcdText="#{b}" lcd-fitX="true" x="100" y="400" width="1720" height="85" data-style='{...}' />
  <rect lcdParts="textBox" lcdText="となります" x="100" y="400" width="1720" height="85" data-style='{...}' />
</g>
```

（`pageInput/tokyu/body/trainTypeChange.svg:64-69` を簡略化したもの）

- `<g lcdParts="arrange">` の**直下**にある `lcdParts="arrangeArea"` の要素（最初に見つかった1個）が描画領域になる（`ArrangeObj.js:29-37`）。arrangeArea が無いと x, y, width, height はすべて 0 のまま
- arrangeArea 以外の直下の子を、軸方向に記述順で詰めて並べる
- 子の座標は arrange が絶対座標で上書きする。子に書いた x / y は配置には効かない（width / height は子の自然サイズ・最大サイズとして効く。1.6節）
- 生成される場所は2つ: トップレベルまたはトップレベルの group 内（`Drawer.js:464-486`）と、別の arrange / slot / コンテナ内 group の中（`ArrangeObj.js:79-82`、`SlotObj.js:210-212`）。どちらの場合も生成直後に `setSize(arrangeArea.width, arrangeArea.height)` を1回呼び、領域に収まるよう圧縮する

### 1.2 arrange 自身に書く属性

| 属性名 | 対象要素/lcdParts | 型・取りうる値 | 既定値 | 変数・式の可否と形式 | 意味 | 根拠（ファイル:行） |
|---|---|---|---|---|---|---|
| `lcdParts` | `<g>` | `"arrange"` | — | 固定 | 整列コンテナにする | `Drawer.js:464`、`ArrangeObj.js:79` |
| `arrange-axis` | arrange | `"x"`、それ以外（`"y"` を想定） | `"x"` | 固定 | 並べる方向。`"x"` と完全一致するときだけ横並び。それ以外の値はすべて縦並び（`"y"` 扱い） | `ArrangeObj.js:13`、各所の `this.axis === 'x'` |
| `arrange-interval` | arrange | 数値（px）。負の値も読める（制限なし） | `0`（読めないときも 0） | 固定（`parseFloat`） | 子同士の間隔 | `ArrangeObj.js:14` |
| `arrange-alignDepth` | arrange（y軸のときだけ効く） | 整数 ≥ 0 | `0`（無効） | 固定（`parseInt`） | 縦に並んだ「行」（x軸 arrange の子）の列の左端を行どうしで揃える。2以上で、列の中の x軸 arrange にも再帰的に揃えをかける（1.7節） | `ArrangeObj.js:19`、`418-423`、`314-402` |
| `arrange-lineAlign` | arrange（alignDepth が有効なとき） | `"center"` / `"left"`（`"left"` 以外はすべて center 扱い） | `"center"` | 固定 | 列数の違う行グループどうしの開始位置。`"left"` なら全グループの開始 x を最も左のグループに合わせる | `ArrangeObj.js:21`、`370-373` |
| `arrangeDirection` | arrange（GObj 系すべてで読むが、使うのは arrange だけ） | `0` / `1`（`parseInt`。`1` 以外は記述順） | `0` | 固定 | `1` のとき**描画時の配置順だけ**を逆にする。サイズ計算は記述順のまま | `GObj.js:11-12`、`ArrangeObj.js:608`、`615-617` |
| `lcd-arg` | arrange | `"名前, 名前, ..."`（カンマ区切り。コロンを含まない宣言形式） | なし | 生パス（drawParams のみ。`$` は不可） | 配列の「宣言」。子の `lcd-arg="x:名前"` を解決するとき、まず宣言した表を探す（2.4節）。値が配列でない名前は捨てる | `ArrangeObj.js:40-48`、`193-194` |
| `lcd-holAlign` | arrange | `"left"` / `"center"` / `"right"`（それ以外は left 扱い） | `"left"` | 固定 | 二つの役割がある。(1) **x軸 arrange の主軸の揃え**（子全体を左詰め・中央・右詰め）。(2) 自分が y軸 arrange の子のときの**交差軸の揃え**。また alignDepth の揃えでは `"center"` だけ中央、ほかは左 | `LcdPartsObj.js:30`、`ArrangeObj.js:522-531`、`535-546`、`360-364` |
| `lcd-verAlign` | arrange | `"top"` / `"center"` / `"bottom"`（それ以外は top 扱い） | `"top"` | 固定 | (1) **y軸 arrange の主軸の揃え**。(2) 自分が x軸 arrange の子のときの交差軸の揃え | `LcdPartsObj.js:16`、`ArrangeObj.js:522-531`、`535-546` |
| `lcd-flex` | arrange | `"true"` のときだけ true | `false` | 固定 | `false`（既定）のとき、圧縮しても領域を超えたら arrange 全体を縦横同じ比率で縮小する（`(x,y)` を基準に `scale`）。`true` なら全体縮小をしない（はみ出す） | `LcdPartsObj.js:31`、`ArrangeObj.js:507-516`、`563-567` |
| `isDraw` | arrange | 論理式 | なし（常に生成） | 論理式（drawParams のほか、arrange / slot の中なら `$` 引数も使える） | 構築時に評価する。偽ならオブジェクトを作らない（場所も取らない） | `Drawer.js:388-392`、`ArrangeObj.js:65-69` |
| `visible` | arrange | 論理式 | なし（常に表示） | 論理式 | 描画時と言語切替時に評価する。偽なら `visibility:hidden`（**場所は取ったまま**） | `LcdPartsObj.js:15`、`83-86`、`ArrangeObj.js:571-573` |
| `lcd-animType` / `lcd-kuruTop` / `lcd-kuruBottom` | arrange | 文字列 / 数値 | `"nothing"` / なし | 固定 | visible が変わったときのアニメーション | `LcdPartsObj.js:19-23`、`89-101`、`ArrangeObj.js:673-678` |
| `filter` | arrange | `url(#id)` など | なし | 固定 | 子をまとめた内側の `<g>` に filter を付ける。`lcd-noFilter="true"` の子はこの filter の外に出る | `GObj.js:9`、`ArrangeObj.js:577-579`、`658-659` |
| `transform` | arrange | SVG transform 文字列 | なし | 固定 | 出力全体を `<g transform>` で包む。レイアウト計算には影響しない | `LcdPartsObj.js:42`、`74-80`、`ArrangeObj.js:669` |
| `shadowId` | arrange | `"id, id"`（カンマ区切り） | なし（親から引き継ぐ） | 固定 | 乗算影（mulShadow）を配下の static に適用する | `Drawer.js:467-470`、`ArrangeObj.js:155-161` |
| 子として読む属性 | arrange（別の arrange の子のとき） | — | — | — | `lcd-fitX` `lcd-fitY` `lcd-margin` `lcd-minComRatio` `lcd-noFilter` `noFilterZ` `lcd-arg`（`名前:配列` 形式）、`argOrder` は1.5節 | — |

**出力されない属性**: arrange の `<g>` に書いたその他の属性（`fill`、`visibility`、`class`、`style` など）は出力に引き継がれない。ArrangeObj は新しく `<g>` を作り、`transform`（`_wrapTransform`）と内側の `filter` 以外は付けない（`ArrangeObj.js:558-573`）。実例の `visibility="hidden"`（`transfers.svg:23`）は効いていない。

### 1.3 lcdParts="arrangeArea"

| 属性名 | 対象要素/lcdParts | 型・取りうる値 | 既定値 | 変数・式の可否と形式 | 意味 | 根拠 |
|---|---|---|---|---|---|---|
| `lcdParts` | `<rect>`（タグは問わない。属性だけで判定） | `"arrangeArea"` | — | 固定 | arrange の領域の定義。arrange の直下にあるものだけが対象で、最初の1個を使う | `ArrangeObj.js:29-31` |
| `x` `y` `width` `height` | arrangeArea | 数値 | `0` | 固定 | 領域。親 arrange の中に入れ子にした場合、x と y は親が上書きする。width と height は「圧縮前の上限」になる（1.6節） | `ArrangeObj.js:33-36` |
| `fill` などその他 | arrangeArea | — | — | — | 出力されない（ガイド表示用）。子の生成ではスキップする | `ArrangeObj.js:149` |

デバッグモードでは arrangeArea の範囲（setSize 後の width / height）を青い破線で描く（`ArrangeObj.js:663-667`）。

### 1.4 子として置ける lcdParts

arrange の直下（およびコンテナ内 group の中）で生成されるのは、次の6種類だけ（`ArrangeObj.js:79-122`）。

| 子の lcdParts | 生成されるもの | 主軸方向のサイズ（getRealSize） | setSize の効き方 |
|---|---|---|---|
| `arrange` | ArrangeObj（入れ子。生成直後に自分の arrangeArea で setSize） | 子の合計＋間隔 | 再帰的に圧縮する |
| `slot` | SlotObj | slotArea の width / height（固定） | **効かない**（`SlotObj.js:341-344`） |
| `textBox` | TextBoxObj | width はテキストの実幅、height は与えた高さ（rect の height）（`TextBoxObj.js:80-82`） | `lcd-flex` が既定の true なら再描画、false なら同じ比率で縮小のみ（`TextBoxObj.js:99-113`） |
| `numbering` | NumIconObj | 短辺の正方形 | 縮小だけ、正方形を保つ（`NumIconObj.js:33-39`） |
| `static` | StaticObj | **0×0** | 効かない。テンプレートの位置にそのまま描く |
| `group` | GroupObj（子は `_buildContainerChildren` で再帰的に生成） | `groupArea` があればその寸法、無ければ **0×0** | groupArea があれば `scale(sx,sy)` で伸び縮みする（縦横の比率は保たない）（`GroupObj.js:61-70`） |

- 上記以外（`text`、`generate`、`numberingIcon`、lcdParts なし）は `null` になり、**何も描かれない**。lcdParts なしの子要素も、その子孫ごと捨てられる
- `mulShadow` と `arrangeArea` はスキップする（`ArrangeObj.js:149-151`）
- `lcd-funcCall` の rect は、ツリーを作る前に `Drawer._resolveFuncCalls` で funcDef の中身に置き換わる。呼び出し元の rect に書いた x / y / width / height / fill / lcd-funcCall 以外の属性（`lcd-arg`、`argOrder`、`slotPoint`、`isDraw`、`lcd-verAlign` など）は、展開した中身の**トップレベルの要素すべて**にコピーされる（`Drawer.js:117`、`137-152`）。実例: `transfers.svg:25`、`defaultLineSVG.svg:176`
- コンテナ内 group の中ではスキップするのが `groupArea` になる。中の子にも同じ6種類のルールが適用され、`lcd-arg` の複製も働く。ただし宣言の表は空（`ArrangeObj.js:117`）

### 1.5 子の側に書く属性（arrange の中の子）

| 属性名 | 対象要素/lcdParts | 型・取りうる値 | 既定値 | 変数・式の可否と形式 | 意味 | 根拠 |
|---|---|---|---|---|---|---|
| `lcd-fitX` | arrange の子すべて | `"true"` のときだけ true | `false` | 固定 | x 方向に「上限なし」で自然サイズを測り直す。交差軸方向（y軸 arrange の子）なら、親の幅いっぱいを割り当てる（1.6節） | `LcdPartsObj.js:35`、`ArrangeObj.js:436-450`、`482` |
| `lcd-fitY` | 同上 | 同上 | `false` | 固定 | y 方向の同じ機能 | `LcdPartsObj.js:36` |
| `lcd-minComRatio` | 同上 | 数値。0〜1 を想定（範囲チェックはない） | `0` | 固定 | 圧縮の下限。`自然サイズ × 比率` 以下には（通常の場合は）縮めない。`1` なら圧縮しない | `LcdPartsObj.js:33-34`、`ArrangeObj.js:465-473` |
| `lcd-verAlign` | x軸 arrange の子 | `"top"` / `"center"` / `"bottom"` | `"top"` | 固定 | 交差軸（縦）の揃え。子ごとに指定する | `ArrangeObj.js:535-546` |
| `lcd-holAlign` | y軸 arrange の子 | `"left"` / `"center"` / `"right"` | `"left"` | 固定 | 交差軸（横）の揃え | 同上 |
| `lcd-margin` | 同上 | 数値（px） | `0` | 固定 | 交差軸の揃えが top / bottom / left / right のときの端からの距離。center のときは無視する | `LcdPartsObj.js:32`、`ArrangeObj.js:538` |
| `lcd-flex` | textBox / arrange | `"true"` / `"false"` | textBox は true（属性が無いとき）、arrange は false | 固定 | 1.4節の表を参照 | `TextBoxObj.js:6`、`LcdPartsObj.js:31` |
| `lcd-arg` | arrange / slot / コンテナ内 group の子 | `"引数名:配列のパス"` | なし | 2節 | 子を配列の要素の数だけ複製する | `ArrangeObj.js:186-212` |
| `argOrder` | `lcd-arg` を持つ子 | `"1"` のときだけ逆順 | 記述順 | 固定 | 複製する順序を逆にする | `ArrangeObj.js:202`、`SlotObj.js:134` |
| `isDraw` | 子 | 論理式 | — | 論理式。`$` 引数を使える（複製ごとに評価する） | 偽なら生成しない（場所も間隔も取らない） | `ArrangeObj.js:65-69` |
| `visible` | 子 | 論理式 | — | 論理式。`$` 引数を使える | 偽なら非表示にするが、**場所は取る** | `ArrangeObj.js:126-128` |
| `lcd-noFilter` / `noFilterZ` | 子 | `"true"` / `"up"`・`"down"` | false / `"up"` | 固定 | 祖先の filter の外に出す。down なら filter の背後、up なら前面 | `LcdPartsObj.js:38-40`、`GObj.js:84-92` |
| `shadowId` | 子 | `"id, id"`、`""` | 親から引き継ぐ | 固定 | 影の切り替え。空文字なら影を無効にする（効果があるのは static） | `ArrangeObj.js:155-161`、`93-96` |
| `lcd-color` | static / group / textBox | 色リテラル / 生パス / `$` パス | — | 生パス | group の場合、値が**配列**で、かつ groupArea を持つなら、色ごとに group を複製する（2.6節） | `ArrangeObj.js:164-182`、`StaticObj.js:51-58` |
| `lcd-fitDir` | **group の子**（arrange の子ではない） | `"screenY"` / `"localX"` / `"localY"` | `"screenY"` | 固定 | 親 group が縦横の比率を変えて伸縮するとき、`rotate(角度,cx,cy)` を持つ子のシアー歪みを防ぐ。arrange 自体はこの属性を読まない | `LcdPartsObj.js:46`、`GroupObj.js:84-123` |
| `slotPoint` | — | — | — | — | arrange の中では無視する（slot の中でだけ意味がある） | — |

### 1.6 サイズ決定と圧縮のアルゴリズム（`setSize`、`ArrangeObj.js:405-519`）

**自然サイズ（構築時）**（`ArrangeObj.js:54-55`、`228-249`）

- 各子の `getRealSize()` を記録する。入れ子 arrange は生成直後に自分の arrangeArea で setSize しているので、**その arrangeArea に収まるよう圧縮した後のサイズ**が記録される
- 自分の自然サイズの主軸方向 = 主軸方向のサイズが 0 でない子の合計 + 間隔 ×（0 でない子の数 − 1）
- 自分の自然サイズの交差軸方向 = 子の交差軸方向のサイズの最大値

**setSize(width, height) の流れ**

0. （y軸かつ alignDepth > 0 のとき）列揃えの前処理を行う（1.7節）
1. **パス1**（実効自然サイズ）: 主軸方向の fit（x軸なら `lcd-fitX`）を持つ子は、主軸方向に 1e9（擬似的な無限大）を与えて setSize し、上限なしの自然サイズを測る。交差軸方向には、交差軸方向の fit があれば 1e9、無ければ `min(交差軸方向の自然サイズ, 自分の交差軸方向のサイズ)` を与える。fit の無い子は、構築時に記録したサイズのままにする
   - textBox の width は実幅を返すが、height は与えた値をそのまま返す（`TextBoxObj.js:82`）。そのため **y軸 arrange の textBox に `lcd-fitY` を付けると、自然な高さが 1e9 になる**。結果として、その textBox が残りの高さを埋める（実例: `defaultLineSVG.svg:255-257` の駅名。番号側は `lcd-minComRatio="1"`）
2. 強制列幅（`_forcedAxisSizes`。1.7節）があれば、それを実効自然サイズの下限にする
3. **パス2**（圧縮量の計算。`_calcAxisSizes`、`257-287`）
   - 各子の最小サイズ = `max(内部の最小, 実効自然サイズ × minComRatio)`。内部の最小は、fit 付きの入れ子 arrange なら `getMinAxisSize`（中の自由な部分を 0 にした最小サイズを再帰的に求める）
   - 内容に使える幅 = 目標サイズ − 間隔 ×（子の数 − 1）。**ここでは、サイズ 0 の子の分も間隔に数える**
   - 自然サイズの合計 ≤ 使える幅 → 自然サイズのまま（**拡大はしない**）
   - そうでなければ、各子 = 最小 + (自然 − 最小) × r。r = (使える幅 − 最小の合計) / (自然 − 最小)の合計。つまり、下限を超える「自由な部分」だけを全員同じ率で縮める
   - 最小の合計だけで使える幅を超える場合 → 各子 = 最小 × (使える幅 / 最小の合計)（下限を割り込む）
4. **パス3**: 子ごとに最終的な setSize をする。主軸方向は計算した圧縮後サイズ。交差軸方向は、交差軸方向の fit があれば**親の交差軸方向いっぱい**、無ければ `min(交差軸方向の自然サイズ, 親の交差軸方向のサイズ)`
5. 子の最終サイズから自分の実サイズを出し直す（間隔は子の数 − 1 個ぶん）
6. `lcd-flex` が false（既定）で、まだ width / height を超えていれば、縦横同じ比率の縮小率 `_uniformScale` を決める（描画時に `translate(x(1-s), y(1-s)) scale(s)`）

**配置（getElement、`ArrangeObj.js:551-670`）**

- 主軸方向の開始位置: 主軸方向の揃え（x軸なら arrange 自身の `lcd-holAlign`、y軸なら `lcd-verAlign`）が right / bottom なら `利用可能サイズ − 合計`、center なら差の半分、それ以外は 0。この合計では、サイズ 0 の子を間隔の数から除く
- 子は記述順に置く（`arrangeDirection="1"` なら逆順）。2個目以降の「描画された子」の前に間隔を入れる。`getElement` が null の子（空テキストの textBox）は場所も間隔も取らない
- 交差軸方向の位置は**子ごとの**揃え属性と `lcd-margin` で決める
- 子の座標は arrange の x, y を足した絶対座標。transform で包まないのは、アニメーションとの競合を避けるため

### 1.7 列の左端揃え（arrange-alignDepth / arrange-lineAlign、`ArrangeObj.js:314-402`）

y軸 arrange に `arrange-alignDepth="N"`（N ≥ 1）を付けると、直下の x軸 arrange（行）について次の処理をする。主な用途は、`lcd-arg` で複製した乗換案内の行を表のように揃えること（実例: `transfers.svg:28-49`）。

1. 行を「子の数（列数）」ごとにグループに分ける
2. グループごとに、各行を上限なしで setSize して、列ごとの最大幅を求める
3. 全体幅がコンテナの幅を超える場合は `_calcAxisSizes` で圧縮する。各列の下限は「その列の minComRatio の最大値 × 列幅」
4. 開始 x は、コンテナの `lcd-holAlign` が `"center"` なら中央寄せ、それ以外は左端
5. `arrange-lineAlign="left"` でグループが2つ以上ある場合は、全グループの開始 x を最も左の値に揃える
6. 各行に、強制列幅と列ごとの絶対 x 座標を渡す。描画時、その行は主軸方向の揃え計算を省き、各列をこの絶対 x に置く
7. N > 1 の場合: 列 i が**グループ内のすべての行で x軸 arrange** なら、その列の範囲をコンテナにして、深さ N−1 で再帰的に揃える（揃え方は左詰め固定）

### 1.8 記述例

```xml
<!-- 横並び: アイコン（圧縮しない）＋ 縦2段の駅名 -->
<g lcdParts="arrange" arrange-axis="x" arrange-interval="10">
  <rect lcdParts="arrangeArea" x="280" y="886" width="500" height="88" />
  <rect lcdParts="textBox" lcdText="#{lineIcon}" lcd-minComRatio="1" lcd-fitX="true"
        x="280" y="886" width="90" height="88" data-style='{...}' />
  <g lcdParts="arrange" arrange-axis="y" arrange-interval="3" lcd-fitX="true">
    <rect lcdParts="arrangeArea" x="380" y="886" width="300" height="88" />
    <rect lcdParts="textBox" lcdText="#{name}" lcd-fitX="true" x="380" y="886" width="300" height="57" data-style='{...}' />
    <rect lcdParts="textBox" lcdText="#{eng}"  lcd-fitX="true" x="380" y="946" width="300" height="28" data-style='{...}' />
  </g>
</g>

<!-- 列の左端揃え: 行（x軸 arrange）を lcd-arg で複製する -->
<g lcdParts="arrange" arrange-axis="y" arrange-interval="40"
   arrange-alignDepth="2" arrange-lineAlign="left" lcd-holAlign="center">
  <rect lcdParts="arrangeArea" x="85" y="480" width="1750" height="500" />
  <g lcdParts="arrange" lcd-arg="row:transfers.transferList" lcd-holAlign="center" arrange-interval="60">
    <rect lcdParts="arrangeArea" x="85" y="480" width="1750" height="140" />
    <rect lcd-funcCall="transferBox" lcd-arg="transfer:$row" x="85" y="480" width="1263" height="140" />
  </g>
</g>
```

---

## 2. lcd-arg による複製（arrange / slot / コンテナ内 group で共通）

### 2.1 書式

二つの形式がある。どちらも同じ属性名 `lcd-arg` を使う。

| 形式 | 書く場所 | 書式 | 動作 | 根拠 |
|---|---|---|---|---|
| **複製**（実際に使われている形式） | arrange / slot / コンテナ内 group の**子** | `lcd-arg="引数名:配列のパス"` | 子を配列の要素の数だけ複製する。各複製では `$引数名` が要素1個を指す | `ArrangeObj.js:186-212`、`SlotObj.js:121-152`、`SlotObj.js:299-324` |
| 宣言（旧仕様の名残。効果は限定的） | arrange **自身** | `lcd-arg="名前, 名前"` | 各名前を drawParams から解決し、配列なら `{名前: 配列}` として持つ | `ArrangeObj.js:40-48` |

複製形式の細かい規則:

- **コロンが必須**。コロンが無ければ無視して、普通の子（1個）として扱う（`ArrangeObj.js:187`）
- 最初の `:` で分割し、前後の空白を除く。引数名が空なら複製しない（`188-190`、`200`）
- 配列のパス（コロンの右側）は、次の順で解決する（`192-199`）
  1. 親 arrange が宣言した名前と**文字列として完全一致**すれば、その配列（arrange の直下の子のときだけ。slot とコンテナ内 group では表が空）
  2. `$` で始まれば引数（args）を辿る（例: `$dispStation.transfersText`、`$transferList`）
  3. それ以外は drawParams を辿る（例: `defaultLine.sections`、`platform.transfers[0]`）
  - どれも**生パス**。`#{}` や式は書けない
- 解決した値が**配列でなければ複製しない**。普通の子として1個だけ生成する（そのとき `$引数名` は未定義）
- 空配列なら、子は0個になる（何も描かれない）
- 各複製の引数は `Object.assign({}, 親の引数, {引数名: 要素})`（`204`）。**外側の引数を引き継ぐ**ので、入れ子にすると内側の子から `$外側` と `$内側` の両方を参照できる。同じ名前なら内側が優先される
- `argOrder="1"` なら配列を逆順にしてから複製する（`202`）
- 複製ごとに `isDraw` を評価する（`$引数` を使える）ので、要素ごとに出し分けができる
- 複製した子は、親の children に記述位置の順で並ぶ。arrange ならそのまま主軸方向に並ぶ

### 2.2 入れ子の例（実テンプレート）

```xml
<!-- platform.svg:122-136 を簡略化。外側で行を、内側で各行の要素を複製する -->
<g lcdParts="arrange" arrange-axis="y" arrange-interval="5">
  <rect lcdParts="arrangeArea" x="280" y="866" width="1600" height="128" />
  <g lcdParts="arrange" lcd-arg="transferList:platform.transfers" lcd-fitX="true" arrange-interval="10">
    <rect lcdParts="arrangeArea" x="280" y="886" width="1600" height="88" />
    <g lcdParts="arrange" lcd-arg="transfer:$transferList" arrange-interval="10" lcd-fitX="true">
      <rect lcdParts="arrangeArea" x="280" y="886" width="500" height="88" />
      <rect lcdParts="textBox" lcdText="#{$transfer.name}" lcd-fitX="true" x="380" y="886" width="300" height="57" data-style='{...}' />
    </g>
  </g>
</g>
```

複製した group の例（`defaultLineSVG.svg:75`）: `<g lcdParts="group" lcd-arg="section:defaultLine.sections">` に groupArea を持たせ、中で `isDraw="$section.type == 0"`、`lcd-color="$section.color1"`、`lcdText="#{$section.lineName}"` を使う。

### 2.3 $引数 の参照書式（属性ごと）

| 属性 | `$引数` の書き方 | 根拠 |
|---|---|---|
| `isDraw` / `visible` | 論理式の中で `$a.b`（例: `$dispStation.name.length >= 3`） | `LcdPartsObj.js:163-165` |
| `slotNum` / `slotPoint` | 数式の中で `$a.b` | `SlotObj.js:61-65`、`143` |
| `lcd-arg`（右側） | `$a.b`（生パス） | `ArrangeObj.js:195-196` |
| `lcd-color` | `$a.b`（生パス） | `StaticObj.js:56` |
| `lcdText`、numbering の `lcd-numKey` `symbolText` `numberText` `lineColor` `outlineWidth` | `#{$a.b}`（テンプレート） | `LcdPartsObj.js:143-153`、`NumIconObj.js:15-19` |

その他の属性（`arrange-interval`、`x` など）は `$` に対応していない。旧文書には「`$引数名` はすべての属性値で置換対象」とあるが、そういう仕組みは存在しない（6節）。

### 2.4 宣言形式（arrange 自身の lcd-arg）の実際の効果

- 宣言した名前は、直下の子の `lcd-arg="x:名前"` で名前が一致したときにだけ使われる。値は drawParams を直接辿った結果と同じなので、**実質的な効果はない**（宣言しなくても drawParams から解決される）
- 子の arrange が `lcd-arg="transfer:platform.transfers[0]"` のような複製形式を持つ場合、その arrange 自身のコンストラクタも、この文字列を宣言として解釈しようとする（`ArrangeObj.js:40-48`）。`"transfer:platform.transfers[0]"` というパスは解決できないので、無害に捨てられる

### 2.5 lcd-arg が効かない場所

- トップレベルの `<svg>` 直下、またはトップレベルの `lcdParts="group"` の直下（Drawer._buildNode が作る場所）では、`lcd-arg` を一切処理しない（`Drawer.js:386-515` に lcd-arg の処理が無い）。複製したいときは arrange か slot の中に置く必要がある

### 2.6 group の lcd-color 配列による複製（lcd-arg より優先）

arrange / slot の子（およびコンテナ内 group の子）の `lcdParts="group"` で、`lcd-color` が**配列**になり、かつ直下に `groupArea` がある場合、色ごとに group を複製する（`ArrangeObj.js:164-182`、`SlotObj.js:89-118`）。

- この判定は lcd-arg より先に行う。条件を満たすと `lcd-arg` は無視される
- この判定では `lcd-color` を **drawParams だけ**で解決する（引数を渡さない: `ArrangeObj.js:167`）。そのため `$` で始まる配列の色では複製されず、生成時に先頭の色だけが使われる（`ArrangeObj.js:104-105`）

---

## 3. lcdParts="slot"（スロット配置コンテナ）

### 3.1 構造

```xml
<g lcdParts="slot" slotNum="defaultLine.stationFrameNum" slotStart="end" setPoint="edge" interval="13">
  <rect lcdParts="slotArea" x="226" y="359" width="1468" height="634" />
  <rect lcd-funcCall="stationInfo" lcd-arg="dispStation:defaultLine.dispStationList" argOrder="1"
        slotPoint="auto" x="1594" y="359" width="200" height="634" />
</g>
```

（`defaultLineSVG.svg:174-177`。lcd-funcCall は事前に展開され、`slotPoint` / `lcd-arg` / `argOrder` は展開後の group にコピーされる）

- 直下の `lcdParts="slotArea"`（最初の1個）を領域にする。主軸方向を `slotNum` 個のスロット座標に分け、子を `slotPoint` 番目のスロット座標に**中心を合わせて**置く
- 子の伸縮はしない。slot 自身も伸縮しない

### 3.2 slot 自身に書く属性

| 属性名 | 対象要素/lcdParts | 型・取りうる値 | 既定値 | 変数・式の可否と形式 | 意味 | 根拠 |
|---|---|---|---|---|---|---|
| `lcdParts` | `<g>` | `"slot"` | — | 固定 | スロット配置コンテナにする | `Drawer.js:487-505`、`ArrangeObj.js:83-84`、`SlotObj.js:213-214` |
| `slotNum` | slot | 正の整数（式の結果は四捨五入） | `1`（属性が無い、NaN、0 以下のとき） | **数式**（drawParams、`$` 引数） | スロット数。構築時に1回だけ評価する | `SlotObj.js:23-30` |
| `axis` | slot | `"x"`、それ以外（`"y"` を想定） | `"x"` | 固定 | 主軸の方向。`"x"` 以外はすべて縦。**接頭辞なし**で、arrange の `arrange-axis` とは名前が違う | `SlotObj.js:15` |
| `setPoint` | slot | `"edge"` / `"center"`（`"center"` 以外はすべて edge 扱い） | `"edge"` | 固定 | スロット座標の決め方（3.5節） | `SlotObj.js:17`、`369-376` |
| `interval` | slot | 数値（px） | `0` | 固定（`parseFloat`） | スロット同士の間隔。**`setPoint="center"` のときだけ**効く（edge では無視する） | `SlotObj.js:21`、`371-372` |
| `slotStart` | slot | `"start"` / `"end"`（`"end"` 以外はすべて start 扱い） | `"start"` | 固定 | `slotPoint="auto"` の子に空いているスロットを割り当てる方向。end なら最後のスロットから割り当てる | `SlotObj.js:19`、`175-183` |
| `isDraw` / `visible` / `lcd-animType` 等 | slot | arrange と同じ | | 論理式 | arrange と同じ | `Drawer.js:388-392`、`SlotObj.js:356-358`、`430-435` |
| `filter` / `transform` / `shadowId` | slot | arrange と同じ | | 固定 | arrange と同じ | `GObj.js:9`、`SlotObj.js:379-381`、`426`、`Drawer.js:490-493` |
| 子として読む属性 | slot（arrange などの子のとき） | | | | getRealSize は slotArea の寸法で固定。`lcd-fitX` / `lcd-fitY` を付けても setSize が効かない。交差軸の揃え（`lcd-verAlign` / `lcd-holAlign`、`lcd-margin`）は効く | `SlotObj.js:336-344` |

**読まない属性**: `spacing`、`base`、`argOrder`（slot 自身には書かない）、`arrange-*`、`lcd-arg`（slot 自身の宣言形式）はいずれも SlotObj では読まない。`axis="vertical"`、`spacing="5px"`、`base="top"` は **textBox**（縦書きテキスト）の属性で（`TextBoxObj.js:71-73`）、slot とは関係ない。`axis` という名前が、slot（x / y）と textBox（vertical など）で別の意味に使われている。

### 3.3 lcdParts="slotArea"

| 属性名 | 対象要素/lcdParts | 型・取りうる値 | 既定値 | 変数・式の可否と形式 | 意味 | 根拠 |
|---|---|---|---|---|---|---|
| `lcdParts` | `<rect>`（属性だけで判定） | `"slotArea"` | — | 固定 | slot の領域。slot の直下にある最初の1個を使う | `SlotObj.js:34-36` |
| `x` `y` `width` `height` | slotArea | 数値 | `0` | 固定 | 領域。slot を arrange の中に入れた場合、x と y は親が上書きする。width と height は変わらない | `SlotObj.js:38-41` |

デバッグモードでは slotArea を緑の破線で描く（`SlotObj.js:420-424`）。

### 3.4 子要素と子に書く属性

置ける子の種類は arrange と同じ6種類（arrange、slot、textBox、numbering、static、group）（`SlotObj.js:196-254`）。ただし次の制限がある。

| 属性名 | 対象要素/lcdParts | 型・取りうる値 | 既定値 | 変数・式の可否と形式 | 意味 | 根拠 |
|---|---|---|---|---|---|---|
| `slotPoint` | slot の直下の子 | 0 から始まる整数（式の結果は四捨五入）、または `"auto"`（前後の空白は除く） | **必須**。無い子は生成すらしない | **数式**（drawParams、`$` 引数。lcd-arg で複製した場合は複製ごとの引数で評価する） | 置くスロットの番号。NaN の子は捨てる。範囲外（< 0 または ≥ slotNum）は描画時に捨てる。同じ番号に複数置くと重なる | `SlotObj.js:72-76`、`61-65`、`143-144`、`387` |
| `lcd-arg` / `argOrder` | slot の子 | arrange と同じ | | 2節 | 複製。宣言の表は無いので、`$` か drawParams で解決する | `SlotObj.js:121-152` |
| `isDraw` | slot の子 | 論理式 | | 論理式 | 偽なら生成しない。auto のスロットも消費しない | `SlotObj.js:197-201` |
| `visible`、`lcd-noFilter`、`noFilterZ`、`shadowId`、`lcd-color` | slot の子 | arrange と同じ | | | | `SlotObj.js:250-252`、`80-86` |
| `lcd-fitX/Y`、`lcd-minComRatio`、`lcd-verAlign`、`lcd-holAlign`、`lcd-margin` | slot の子 | — | — | — | **slot では使わない**。交差軸方向は常に slotArea の中央 | `SlotObj.js:400-402` |

`slotPoint="auto"` の割り当て（`SlotObj.js:170-190`）:

1. 数値の slotPoint を持つ子が使う番号を「使用済み」にする
2. 未使用の番号を、`slotStart` が start なら 0 から順に、end なら slotNum−1 から逆順に並べる
3. auto の子に、記述順（lcd-arg で複製したものは複製順。`argOrder="1"` なら逆順）で割り当てる。空きが足りなければ、余った子は捨てる

（実例: 進行方向によって、`slotStart="end"`＋`argOrder="1"` の組と `slotStart="start"`＋`argOrder="1"` の組を切り替えている。`defaultLineSVG.svg:174-181`）

### 3.5 配置の計算（`SlotObj.js:361-413`）

S = slotArea の主軸方向の開始位置（x軸なら x）、L = 主軸方向の長さ、N = slotNum、g = interval とする。

| setPoint | スロット i の座標 |
|---|---|
| `edge`（既定）, N = 1 | `S + L/2` |
| `edge`, N ≥ 2 | `S + i/(N−1) × L`（スロット 0 が左端、スロット N−1 が右端。interval は無視） |
| `center` | `w = (L − (N−1)g) / N` として `S + i(w + g) + w/2`（各セルの中心） |

- 子の主軸方向の位置 = スロット座標 − 子の主軸方向のサイズ / 2（**中心を合わせる**）
- 子の交差軸方向の位置 = slotArea の交差軸方向の開始位置 + (slotArea の交差軸方向の長さ − 子のサイズ) / 2（**常に中央**）
- `getRealSize()` が 0×0 の子は描かない（`SlotObj.js:390-391`）。つまり **static や groupArea の無い group を slot の直下に置いても描画されない**。図形を置くときは groupArea を持つ group で包む（実例: `defaultLineSVG.svg:186-226`）
- 子のサイズは変えない。子の arrange は生成直後の自分の arrangeArea での圧縮だけを受けて、そのままの大きさで置かれる。スロットの間隔より大きい子ははみ出し、重なる
- スロット座標は描画のたびに計算し直す。そのため slot を arrange の中に入れて位置が動いても追従する

### 3.6 記述例

```xml
<!-- 現在位置マーカー: 2N−1 個のスロット（駅と駅間）のうち、式で決めた番号に置く -->
<g lcdParts="slot" slotNum="defaultLine.stationFrameNum * 2 - 1">
  <rect lcdParts="slotArea" x="226" y="721" width="1468" height="87" />
  <g lcdParts="group" isDraw="whole.direction == 0"
     slotPoint="(defaultLine.drawPos + (defaultLine.stationFrameNum - defaultLine.dispStationList.length) * 2)">
    <rect lcdParts="groupArea" x="172" y="721" width="108" height="87" />
    <polygon lcdParts="static" points="172,719 232,719 276,764.5 233,809 173,809 216,764.5" fill="white" />
  </g>
</g>

<!-- 等間隔のセル配置 -->
<g lcdParts="slot" axis="y" slotNum="4" setPoint="center" interval="10" slotStart="start">
  <rect lcdParts="slotArea" x="0" y="0" width="300" height="400" />
  <rect lcdParts="textBox" lcdText="#{$item}" lcd-arg="item:list" slotPoint="auto"
        x="0" y="0" width="300" height="80" data-style='{...}' />
</g>
```

---

## 4. 属性ごとの変数・式の可否（まとめ）

| 属性 | 形式 |
|---|---|
| `isDraw`、`visible` | 論理式（`$` 可） |
| `slotNum`、`slotPoint` | 数式（`$` 可）。`slotPoint` は `"auto"` も可 |
| `lcd-arg`（子: `名前:パス`） | 生パス（`$` 可。宣言の表 → `$` → drawParams の順） |
| `lcd-arg`（arrange 自身: `名前, 名前`） | 生パス（drawParams のみ） |
| `lcd-color` | 色リテラル（`#` `rgb(` `rgba(` `hsl(` `hsla(` `url(`）または生パス（`$` 可） |
| `arrange-axis`、`arrange-interval`、`arrange-alignDepth`、`arrange-lineAlign`、`arrangeDirection`、`axis`、`interval`、`setPoint`、`slotStart`、`argOrder`、`lcd-holAlign`、`lcd-verAlign`、`lcd-flex`、`lcd-fitX`、`lcd-fitY`、`lcd-margin`、`lcd-minComRatio`、`lcd-fitDir`、`lcd-noFilter`、`noFilterZ`、`filter`、`transform`、`shadowId`、arrangeArea / slotArea の `x y width height` | 固定（変数不可） |

---

## 5. 圧縮・整列の要点（エディタの説明文向け）

- **arrange**: 子を記述順に縦または横に詰めて並べる。合計が領域を超えたら縮める。足りないときに広げることはしない
- **縮め方**: 各子は `lcd-minComRatio` で「ここまでは縮めない」という下限を持つ。下限を超える部分だけを全員同じ率で縮める。`1` なら縮めない、`0`（既定）なら際限なく縮む。下限の合計だけで入らない場合は、下限ごと比例して縮める
- **lcd-fitX / lcd-fitY**: 「テンプレートの rect の大きさに関係なく、中身の本来の大きさを基準にする」指定。並べる方向に付けると、テキストが長いほど縮み方を全員で揃えられる。直交する方向に付けると、親の幅（高さ）いっぱいを使う。縦に並べた textBox に lcd-fitY を付けると、残りの高さを埋める部品になる
- **揃え**: 並べる方向の揃えは arrange 自身の `lcd-holAlign`（横並び）または `lcd-verAlign`（縦並び）。直交する方向の揃えは子ごとに指定する。`lcd-margin` は直交する方向で端に寄せたときの余白
- **lcd-flex**（arrange）: 既定（false）では、縮めてもまだはみ出すときに全体を縦横同じ比率で縮小する。true なら縮小しない
- **列の左端揃え**: 縦に並べた行（横並びの arrange）の列の左端を表のように揃える。列数が同じ行どうしで揃え、`arrange-lineAlign="left"` で列数の違うグループの左端も揃える
- **slot**: 領域を N 点に分け、子の中心をその点に合わせる。edge は両端を含む等分の点、center はセルの中心。大きさは変えない。`slotPoint` に番号を式で書くか、`auto` で空いている番号に詰める

---

## 6. 不明点・注意

### コードと文書の食い違い

1. **lcd-arg の子の書式**: `doc/lcdPartsObjectSpec.md:86-105`、`doc/QA.txt:63` は、子に `lcd-arg="$a"` と書けば複製するとしている。実装は `lcd-arg="引数名:パス"` の**コロン形式だけ**に対応し、`"$a"` は無視される（`ArrangeObj.js:184-187`）。親側の宣言は不要になっている
2. **$引数の展開範囲**: 文書は「`$引数名` はすべての属性値で置換」「`lcdText="$stations.name"`」としている。実装では属性ごとに書式が違う（2.3節）。lcdText は `#{$stations.name}` と書く必要がある
3. **lcd-verAlign の値**: `doc/lcdParts.md:75` は `top / middle / bottom` としている。実装は `"center"` で判定するので（`ArrangeObj.js:528`、`542`）、`middle` と書くと top 扱いになり、margin も効く
4. **圧縮アルゴリズム**: `doc/lcdPartsObjectSpec.md:116-123` は「全員同じ率で縮め、下限に達した子を固定して再計算する」反復方式を説明している。実装は「各子 = 下限 + (自然 − 下限) × 同じ率」を一回で計算する方式で（`ArrangeObj.js:257-287`）、結果が違う
5. **文書にない属性**: slot / slotArea、`slotNum`、`slotPoint`、`setPoint`、`slotStart`、`interval`、`axis`、`argOrder`、`arrangeDirection`、`arrange-alignDepth`、`arrange-lineAlign` は、`doc/` にも `manuals/` にも記載がない（`manuals/drawParamsSpec.md:149` の `slotNum` は drawParams の項目で別物）
6. **lcdParts の名前**: `doc/lcdParts.md:15` は `numberingIcon` としているが、arrange / slot の中で生成されるのは `numbering` だけ（`ArrangeObj.js:87`）
7. `doc/lcdPartsObjectSpec.md:74` は「最初の子要素が arrangeArea であること」としているが、実装は直下のどこにあってもよい（最初に見つかった1個を使う）

### バグらしい挙動・注意点

1. **サイズ 0 の子と間隔の数え方が不整合**: `_computeNaturalSize`（`228-249`）と getElement の合計（`586-596`）はサイズ 0 の子を間隔の数から除く。一方、`_calcAxisSizes`（`261`）、setSize の実サイズ（`496`）、`getMinAxisSize`（`303`）は子の総数 − 1 で数える。さらに getElement の配置ループは「要素を返した子」の後に間隔を入れるので（`638`、`650-651`）、static や groupArea の無い group（サイズ 0 だが要素を返す）が arrange の直下にあると、その分の間隔が余計に入る。その結果、right / center の揃えが間隔ぶんずれる。tokyu のテンプレートでは、該当する arrange が `arrange-interval="0"` なので表面化していない
2. **`_uniformScale` が元に戻らない**: setSize で縮小率が 1 未満になったときだけ代入しており（`511-515`）、1 に戻す処理がない。setSize は何度も呼ばれる（パス1で 1e9、列揃えの前処理、パス3）。一度縮小率が付くと、その後に十分な大きさを与えても縮小が残る可能性がある（未検証）
3. **slot は親 arrange の圧縮に応じない**: setSize が何もしないので（`SlotObj.js:341-344`）、親が縮めようとしても slotArea の大きさのままになる。親の実サイズ計算と実際の描画がずれる
4. **lcd-flex="false" の textBox は arrange で動かない**: 非 flex の textBox は、生成時の座標で描いた要素を使い回す（`TextBoxObj.js:124-129` で再描画しない）。そのため setCoordinate で位置を変えても、テキストはテンプレートの位置に残る（縮小のときの `translate` だけは新しい座標を使う）。arrange の中では lcd-flex を false にしない方がよい（未検証。コードからの推論）
5. **static は arrange の中でも動かない**: StaticObj は setCoordinate の座標を使わず、テンプレートの位置に描く。arrange の直下に置いた static は整列の対象にならない（サイズ 0）。整列させたいときは groupArea 付きの group で包む
6. **論理式では四則演算ができない**: `isDraw="a + 1 == 2"` と書くと、`!!a` として評価され、残りは無視される（`ExprParser.js:114-149`）。数式（slotNum / slotPoint）に比較演算子を書いた場合も、比較の手前で評価が止まり、残りは黙って捨てられる（`ExprParser.js:157-206`）。どちらもエラーにならない
7. **未知の属性**: 実テンプレートにある `argDirection="0"`（`defaultLineSVG.svg:75`、`overLineSVG.svg:67`）は、どこでも読まれていない（効果なし）。arrange の `<g>` に書いた `visibility` / `fill` も出力されない（1.2節）
8. **`$` 色配列の group は複製されない**: 2.6節のとおり
9. **lcd-arg に関わる名前の衝突**: arrange 自身に複製形式の `lcd-arg` があると、その arrange のコンストラクタも同じ文字列を宣言として解釈しようとする（2.4節）。今のところ無害だが、宣言形式と複製形式が同じ属性名を共有している
10. **arrangeDirection は arrange 専用**: GObj で読み込むので、group / slot にも値は入るが、使うのは ArrangeObj.getElement だけ（`ArrangeObj.js:608`）
11. **funcCall で属性が増える**: funcDef のトップレベルに要素が複数あると、`slotPoint` / `lcd-arg` などが全部の要素にコピーされ、それぞれ独立に複製・配置される（`Drawer.js:145-153`）
12. `lcd-minComRatio` は範囲チェックをしない。1 を超える値にすると、自由な部分が負になり、意図しないサイズになりうる（未検証）
