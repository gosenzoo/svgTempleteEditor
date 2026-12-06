# 調査C: テキスト・アイコン・ナンバリング・乗算影

流用元 `trainLCD_claude/public/Drawer` の実装（コード）を正として、テンプレートSVGに書ける要素・属性を洗い出した結果。
根拠のパスは `public/Drawer/` からの相対パス。行番号は調査時点（コミット 0b6c669）のもの。

- 対象ファイル: `src/objects/TextBoxObj.js`, `TextBlockObj.js`, `NumIconObj.js`, `src/utility/TextDrawer.js`, `IconDrawer.js`, `NumIconDrawer.js`, `MulShadowUtil.js`
- 関連して読んだ箇所: `src/objects/LcdPartsObj.js`（共通属性・テンプレート展開）, `src/objects/StaticObj.js`（lcd-color 解決）, `src/main/Drawer.js` / `src/objects/ArrangeObj.js` / `src/objects/SlotObj.js`（各パーツの生成箇所と shadowId 伝播）
- 実使用例: `pageInput/tokyu/{header,body}/*.svg`

---

## 0. 値の書き方（変数・式）の種類

属性ごとに使える書き方が違う。エディタでは属性ごとに入力モードを分ける必要がある。

| 形式 | 書き方 | 解決規則 | 使われる属性 | 根拠 |
|---|---|---|---|---|
| **T: `#{}` テンプレート** | `次は#{nowStation.name}駅`、`#{$dispStation.name[0]}` | 文字列中の `#{…}` を置換。中身は前後空白を除去し、`$` 始まりなら args（lcd-arg で渡された引数）、それ以外は drawParams をドット記法・ブラケット記法（`a.b[0]`）でたどる。`null`/`undefined` は空文字。それ以外は `String(val)`（配列は `a,b`、オブジェクトは `[object Object]`）。演算・式は書けない。`}` を含む式は書けない（正規表現 `#\{([^}]+)\}`） | `lcdText`（textBox / text）, numbering の `lcd-numKey` `symbolText` `numberText` `lineColor` `outlineWidth` | LcdPartsObj.js:106-153 |
| **P: 生の変数パス / 色リテラル** | `defaultLine.rootSection.color`、`$color[1]`、`#ff0000`、`url(#grad)` | 前後空白除去後、`#` `rgb(` `rgba(` `hsl(` `hsla(` `url(` で始まれば（大小無視）リテラル。`$` 始まりは args、それ以外は drawParams のパス。`#{}` は使えない。**`red` 等の色名はパス扱いになり解決できない** | `lcd-color` | StaticObj.js:51-58 |
| **E: 式** | `(whole.direction == 0) and $dispStation.isGray` | ExprParser の式（詳細は別調査）。識別子は `$`→args、それ以外 drawParams。`true`/`false`/数値リテラル | `visible`, `isDraw`（全パーツ共通） | LcdPartsObj.js:83-86, 156-168 / Drawer.js:387-392 / ArrangeObj.js:64-69 |
| **L: リテラル** | 数値・文字列・JSON をそのまま | 変数不可 | 上記以外（`x` `y` `width` `height` `data-style` `lang` `axis` `spacing` `breakType` `interval` `shadowId` など） | 各所 |

> 補足: `lcdText` などの展開は**オブジェクト生成時に1回だけ**行われる（TextBoxObj.js:18-19, TextBlockObj.js:41-42, NumIconObj.js:14-18）。言語切替（`langChange`）では再展開されず、`visible` の再評価とアニメーションだけが行われる（TextBoxObj.js:181-183）。

---

## 1. lcdParts="textBox"（TextBoxObj + TextDrawer）

### 1.1 構造

- 要素: `<rect>`（実例は 157 件すべて `<rect>`）。コードはタグ名を見ないので他の要素でも属性さえあれば動くが、`x/y/width/height` を属性で持つ要素が前提。
- rect 自体は出力しない。`(x, y, width, height)` を描画枠として、`lcdText` を展開した文字列を描く。
- 生成箇所: SVG ルート直下 / `group` 配下（Drawer.js:448-457）、`arrange` / `slot` 配下（ArrangeObj.js:85-86, SlotObj.js:215-216）。

### 1.2 textBox 固有の属性

| 属性名 | 対象 | 型・取りうる値 | 既定値 | 変数・式 | 意味 | 根拠 |
|---|---|---|---|---|---|---|
| `x` `y` `width` `height` | textBox | 数値（parseFloat） | 0 | L | 描画枠。テキストの**ベースライン≒枠下端**、**枠の高さ＝字の高さ（キャップハイト）**として描く（1.5節） | TextBoxObj.js:12-15 |
| `lcdText` | textBox | 文字列 | `''` | T | 描画内容。`:` を含むと文中アイコンモード（2節） | TextBoxObj.js:18-19 |
| `data-style` | textBox | JSON 文字列（1.3節） | パース失敗・未指定時 `{}` | L | フォント・色・揃え等 | TextBoxObj.js:22-26 |
| `lcd-color` | textBox | 色リテラル / 変数パス / `$引数` | なし | P | 解決できたら `data-style` の `fill` を上書き（配列なら先頭要素）。解決結果が空なら無視 | TextBoxObj.js:29-34 |
| `lang` | textBox | `ja` / `en` / その他 | `null`→`ja` 扱い | L | 字の高さの測定文字（`ja`=「寺」、それ以外=「H」）と、`ja` のときだけベースラインを `0.08×fontSize` 上げる補正 | TextBoxObj.js:70, TextDrawer.js:76, 125-127, 376-384 |
| `axis` | textBox | `vertical` / その他 | なし（横書き） | L | `vertical` で縦書き（1.6節）。縦書きでは文中アイコン不可 | TextBoxObj.js:71, TextDrawer.js:41-43 |
| `spacing` | textBox（縦書き） | 数値（`5px` も parseFloat で 5） | **未指定だと NaN**（不明点参照） | L | 縦書きの文字間隔 | TextBoxObj.js:72, TextDrawer.js:154-166 |
| `base` | textBox（縦書き） | 任意 | `bottom` | L | 読まれて渡されるが**描画に使われない**（常に下揃え） | TextBoxObj.js:73, TextDrawer.js:154-175 |
| `data-text-height-ratio` | textBox | 数値 | 1（0・非数も 1） | L | **文中アイコンモードのときだけ**有効。テキストの高さ＝`height×比`、縦は中央寄せ。アイコンは常に枠の高さ | TextBoxObj.js:75, TextDrawer.js:44-46, 214, 270-272 |
| `data-textHeightRatio` | （実例のみ） | — | — | — | **コードは読まない**（表記ゆれ。不明点参照） | pageInput/tokyu/body/defaultLineSVG.svg ほか |
| `lcd-flex` | textBox | `"false"` で無効 / 属性なしで有効 / `"true"` で有効 / **その他の値は無効** | 属性なし→`true` | L | true: setSize で枠幅を変えて再描画（横方向に圧縮）。false: 自然サイズを保ったまま縦横同率縮小（拡大はしない）し、`(x,y)` 基準の scale を付ける | TextBoxObj.js:6, LcdPartsObj.js:31, TextBoxObj.js:99-112, 136-141 |
| `shadowId` | textBox（root/group 配下のみ） | カンマ区切りID | なし | L | 5節参照。**実質的に効かない**（不明点参照） | Drawer.js:451-455 |
| `fill` | textBox | 任意 | — | — | **描画に使わない**（エディタ上の枠の目印用） | — |
| `data-basePoint` | （実例のみ） | — | — | — | Drawer は読まない（旧 `public/js/functinons.js` でのみ参照） | grep 結果 |

### 1.3 data-style の全キー

`data-style` は `JSON.parse` され、TextDrawer が一部を特別扱いした後、**残りのキーをすべて CSS としてそのまま `style` 属性に書き出す**（camelCase → kebab-case 変換、`key:value;` の連結）（TextDrawer.js:129, 337-347）。つまり任意の CSS プロパティを書ける。

| キー | 型・取りうる値 | 既定値 | 特別扱いの内容 | 根拠 |
|---|---|---|---|---|
| `fontFamily` | 文字列（例 `"BIZ UDGothic"`, `"sans-serif"`, `"ShinGoPr6N, BIZ UDGothic"`） | なし（未指定時は測定が `'undefined'` フォントになる） | 字の高さ測定（`${size}px ${fontFamily}` で canvas 描画）と幅測定（総称名 `sans-serif` `serif` `monospace` `cursive` `fantasy` `system-ui` 以外は**全体を1組の `'…'` で囲む**）に使用。CSS `font-family` にも出力 | TextDrawer.js:100, 321-325, 374 |
| `fontWeight` | `"bold"` `"600"` `"400"` `"regular"` など | 測定時 `normal` | 幅測定で `"regular"` を `normal` に読み替え。CSS にはそのまま出る（`font-weight:regular` は CSS として無効） | TextDrawer.js:318 |
| `textAnchor` | `"start"` / `"middle"` / `"end"` | `start`（その他の値も start） | SVG の text-anchor は使わず、自前で x を計算して常に `text-anchor:start` で出力。middle=枠中央、end=枠右端に揃える。**文中アイコンモードでは無効（常に左詰め）** | TextDrawer.js:114-123, 261-307 |
| `fill` | CSS 色（`"rgb(255, 255, 255)"` 等） | CSS 既定（黒） | 特別扱いなし（CSS `fill` として出力）。`lcd-color` があれば上書きされる | TextBoxObj.js:33 |
| `letterSpacing` | ①文字列 `"5px"` ②オブジェクト `{"2": "30px", "3": "20px"}`（キー＝文字数） | なし | ②は文字数（文中アイコンモードでは「テキスト文字数＋アイコン数」）に一致するキーの値を使い、無ければ `"0px"`。幅計算に `(文字数−1)×parseInt(値)` を加える。文中アイコンモードではユニット間の間隔にも使う。CSS `letter-spacing` にも出力 | TextDrawer.js:84-91, 202-211, 329-331 |
| `stroke` | オブジェクト `{"strokeWidth": 数値, "stroke": 色}` | なし | `strokeWidth>0` なら同じ text を複製し `stroke-width=strokeWidth×2`, `stroke=色` を付けて背面に置く（縁取り）。CSS には出力しない | TextDrawer.js:92-97, 136-146 |
| `isComIcon` | 真偽値 | `false`（`=== true` のときのみ真） | 文中アイコンモードで、true=アイコンも含め全体を均等圧縮、false=アイコンと間隔は固定しテキストだけ圧縮。CSS にも `is-com-icon:true` として出力される（無害） | TextDrawer.js:222-254 |
| `textShadow` ほか任意 | CSS 値 | — | 特別扱いなし。`text-shadow:…` 等としてそのまま出力 | TextDrawer.js:337-344 |

実例（pageInput 全体）で使われているキーは `fontFamily` `fontWeight` `textAnchor` `fill` `letterSpacing`（文字列・オブジェクト両方）`textShadow` のみ。`stroke` / `isComIcon` はテンプレート実例なし。

### 1.4 共通属性（LcdPartsObj 由来。詳細は配置系の調査に委ねる）

textBox でも読まれるもの: `visible`(E), `isDraw`(E), `lcd-holAlign`, `lcd-verAlign`, `lcd-margin`, `lcd-minComRatio`, `lcd-fitX`, `lcd-fitY`, `lcd-fitDir`, `lcd-noFilter`, `noFilterZ`, `transform`（出力をラッパー `<g transform>` で包む）, `lcd-animType`（`kuru` / `fade` / `nothing`。既定 `nothing`）, `lcd-kuruTop`, `lcd-kuruBottom`, `lcd-arg`（arrange/slot 内での引数展開）（LcdPartsObj.js:15-46, Animator.js:298-354）。

### 1.5 描画規則（横書き・アイコンなし）

TextDrawer.createByArea（TextDrawer.js:74-153）:

1. フォントサイズ = `height ÷ (字の高さ比)`。字の高さ比は canvas に 100px で「寺」(ja) または「H」を描いて実測（フォント×言語でキャッシュ）（352-409）。→ **rect の高さは em ボックスではなく字の高さ**。
2. 幅を canvas で測り、枠幅を超えたら `textLength=枠幅` と `lengthAdjust="spacingAndGlyphs"` で横に圧縮（102-106）。
3. x は `textAnchor` に応じて自前計算、y は `y + height`（ja は `−0.08×fontSize`）（114-127）。
4. 戻り値の幅（実描画幅）が `realWidth`、`realHeight` は常に枠の `height`（TextBoxObj.js:78-90）。
5. 展開後の文字列が空なら何も描かず、実サイズ 0×0（TextBoxObj.js:55-61）。描画失敗（文中アイコンの書式エラー）なら幅 0・高さは枠の高さ（TextBoxObj.js:83-90）。

### 1.6 縦書き（axis="vertical"）

TextDrawer.createByAreaVertical（TextDrawer.js:154-175）:
- 1文字ずつ `width×width` の正方形枠に `createByArea(…, "ja")` で描く（`lang` 属性は無視）。
- **最後の文字を枠の下端に置き、上へ積む**（下揃え）。間隔は `spacing`。
- 合計高さが枠の高さを超えたら、下端基準で縦方向だけ縮める。
- 戻り値に幅がないため、realWidth は枠の幅。

### 1.7 最小記述例

```xml
<!-- 横書き・変数埋め込み・中央揃え -->
<rect lcdParts="textBox" lcdText="次は #{whole.nowStation.name}"
      x="100" y="200" width="800" height="80" fill="#99999950"
      data-style='{"fontFamily": "BIZ UDGothic", "fontWeight": "600", "textAnchor": "middle", "fill": "rgb(255, 255, 255)"}'
      lang="ja" />

<!-- 文字数ごとの字間・lcd-color で文字色を変数から -->
<rect lcdParts="textBox" lcdText="#{whole.trainType.name}" lcd-color="whole.trainType.color"
      x="40" y="40" width="300" height="60"
      data-style='{"fontFamily": "sans-serif", "fontWeight": "bold", "textAnchor": "middle", "letterSpacing": {"2": "30px", "3": "20px"}}' />

<!-- 縦書き（spacing は必ず書く） -->
<rect lcdParts="textBox" lcdText="#{$dispStation.name}" axis="vertical" spacing="5"
      x="1657" y="359" width="74" height="355"
      data-style='{"fontFamily": "BIZ UDGothic", "fontWeight": "600", "textAnchor": "middle"}' />

<!-- 縁取り -->
<rect lcdParts="textBox" lcdText="渋谷" x="0" y="0" width="200" height="50"
      data-style='{"fontFamily": "sans-serif", "fill": "#fff", "stroke": {"strokeWidth": 3, "stroke": "#000"}}' />
```

---

## 2. lcdText の文法

| 項目 | 仕様 | 根拠 |
|---|---|---|
| 変数展開 | `#{パス}` / `#{$引数パス}`（0節 T 形式）。存在しない参照は空文字 | LcdPartsObj.js:143-153 |
| 文中アイコン | 展開後の文字列に `:` が1つでも含まれるとアイコンモード。`:` で分割し、**偶数番目（0始まり）＝テキスト、奇数番目＝アイコンキー**。例 `":M:京浜東北線"` → [`""`(text), `M`(icon), `京浜東北線`(text)]。`"A:x:B:y:C"` のように並べられる | TextDrawer.js:44-46, 180-198 |
| アイコン書式エラー | `:` の個数が奇数（分割数が偶数）なら `null` を返し何も描かない。エスケープ手段なし。**`12:30` のような普通のコロンも描画されなくなる** | TextDrawer.js:181-183 |
| アイコンキーの参照先 | TextDrawer に渡された iconDict（7節）。キーが無ければ場所（正方形1個分）だけ確保して何も描かない | TextDrawer.js:279-302 |
| 空要素 | 分割結果の空文字は無視。全部空なら `null` | TextDrawer.js:190, 199 |
| 改行 | **textBox には改行機能なし**（改行文字はそのまま text 要素に入る）。改行は lcdParts="text"（3節）で `\n` を使う | TextBlockObj.js:43 |
| 空文字 | 展開後が空なら要素を出さない（サイズ 0） | TextBoxObj.js:55-61 |

文中アイコンモードの配置（TextDrawer.js:176-310）:
- アイコン1個＝幅 `height` の正方形、テキストは `height×data-text-height-ratio` の高さで縦中央。
- ユニット間に `letterSpacing`（px）の間隔。
- 枠幅を超えたら `isComIcon` に従い圧縮（1.3節）。テキスト部分の幅が確保できない場合は全体を均等圧縮にフォールバック。
- 常に枠の左端 `x` から並べる（`textAnchor` 無効）。
- アイコン描画: iconDict の値が文字列なら `<image href=値 x y width=ユニット幅 height=height>`、オブジェクトなら IconDrawer.createIcon（7節）。

実データの例（drawParams.json:98-104）: `"transfersText": [":M:京浜東北線", ":O:大井町線"]`。Controller は `item.lineIcon + item.name` で連結している（Controller/src/obj/ProgressController.js:626-631）。

```xml
<!-- 文中アイコン（テキスト側を高さ 0.95 倍に） -->
<rect lcdParts="textBox" lcdText=":M:京浜東北線" x="0" y="0" width="300" height="31"
      data-style='{"fontFamily": "BIZ UDGothic", "fontWeight": "600", "letterSpacing": "4px"}'
      data-text-height-ratio="0.95" />
```

---

## 3. lcdParts="text" / "textArea" / "textLine"（TextBlockObj）

### 3.1 構造

```
<g lcdParts="text" lcdText=… [interval] [lcd-holAlign] [lcd-verAlign] [breakType]>
    <rect lcdParts="textArea" x y width height />   … ブロック全体の枠
    <rect lcdParts="textLine" height data-style … /> … 1行の高さとスタイル
</g>
```

- textArea / textLine は `<g>` の**直下の子**から `lcdParts` 値で探す（同名が複数あれば最後のもの）（TextBlockObj.js:10-17）。
- 生成されるのは **Drawer の SVG ルート直下 / group 配下のみ**（Drawer.js:458-460）。**arrange / slot 配下では未対応**（ArrangeObj.js:79-121、SlotObj.js:215-218 に分岐なし → 無視される）。
- 実サイズ（getRealSize）は基底のまま 0×0（setSize 未実装）。配置計算には参加しない。

### 3.2 属性

| 属性名 | 対象 | 型・取りうる値 | 既定値 | 変数・式 | 意味 | 根拠 |
|---|---|---|---|---|---|---|
| `lcdText` | text（g） | 文字列 | `''` | T | 展開後、**2文字の `\n`（バックスラッシュ＋n）と実際の改行文字**で行に分割 | TextBlockObj.js:41-43 |
| `interval` | text | 数値 | 0 | L | 行間（px） | TextBlockObj.js:46 |
| `lcd-holAlign` | text | `left` / `center` / `right` | `left`（不明値は start） | L | 各行の textAnchor（start/middle/end）に変換 | TextBlockObj.js:48-51 |
| `lcd-verAlign` | text | `top` / `center` / `bottom` | `top`（不明値は top） | L | ブロック全体の縦位置。**`middle` ではなく `center`** | TextBlockObj.js:54, 119-127 |
| `breakType` | text | `"1"` / その他 | `"0"` | L | `"1"` で枠幅を超える行を自動折り返し（圧縮なしで収まる最大文字数を二分探索、**文字単位**で分割）。それ以外は折り返さず行ごとに横圧縮 | TextBlockObj.js:57, 62-103 |
| `x` `y` `width` `height` | textArea | 数値 | 0 | L | ブロック枠。下端を超える行は描かない（縦圧縮はしない） | TextBlockObj.js:20-23, 131-132 |
| `height` | textLine | 数値 | 0（0 なら何も描かない） | L | 1行の高さ（＝字の高さ。1.5節と同じ） | TextBlockObj.js:26, 114 |
| `data-style` | textLine | JSON（1.3節と同じ） | `{}` | L | 行のスタイル。`textAnchor` は `lcd-holAlign` で上書きされる | TextBlockObj.js:27-31, 139-140 |
| `lang` | textLine | 1.2節と同じ | null | L | 同上 | TextBlockObj.js:34 |
| `spacing` `base` | textLine | — | — | L | 読まれて TextDrawer に渡るが、`axis` は常に null（横書き固定）なので実質不使用 | TextBlockObj.js:35-36, 149 |
| `data-text-height-ratio` | textLine | 数値 | 1 | L | 行内に文中アイコンがある場合のみ有効 | TextBlockObj.js:37 |
| `x` `y` `width` | textLine | — | — | — | **読まない**（位置と幅は textArea を使う） | — |
| 共通 | text | `visible` `isDraw` `transform` `lcd-animType` 等 | — | E/L | 1.4節と同じ（`lcd-color` `shadowId` は**未対応**） | TextBlockObj.js:166-184 |

### 3.3 動作

- 各行の y = ブロック先頭 + i×(行高さ＋interval)。空行は位置だけ確保して描かない（TextBlockObj.js:129-136）。
- 行ごとに TextDrawer.create を呼ぶので、行内の `:` は文中アイコンとして扱われる。

```xml
<g lcdParts="text" lcdText="#{message.text}" lcd-holAlign="left" lcd-verAlign="top" interval="25" breakType="1">
    <rect lcdParts="textArea" x="60" y="500" width="1800" height="460" fill="#bbbbbb80" />
    <rect lcdParts="textLine" x="60" y="500" width="1800" height="50" fill="#bbbbbb80"
          data-style='{"fontFamily": "BIZ UDGothic", "fontWeight": "600"}' />
</g>
```
（pageInput/tokyu/body/infoMessage.svg:30-33 の実例）

---

## 4. lcdParts="numbering"（NumIconObj + NumIconDrawer）

### 4.1 属性

| 属性名 | 対象 | 型・取りうる値 | 既定値 | 変数・式 | 意味 | 根拠 |
|---|---|---|---|---|---|---|
| `x` `y` `width` `height` | numbering（`<rect>`） | 数値 | 0 | L | 枠。アイコンは **一辺＝min(width,height) の正方形を (x,y) 左上に**置く（中央寄せしない） | NumIconObj.js:8-11, 21-23, 54-59 |
| `lcd-numKey` | numbering | プリセットキー（例 `N_tokyu`） | `''` | T | 使うナンバリングプリセット。空なら何も描かない（エラーなし） | NumIconObj.js:14, 51, NumIconDrawer.js:10 |
| `symbolText` | numbering | 文字列 | `''` | T | プリセットの `symbolArea` に描く路線記号 | NumIconObj.js:15, NumIconDrawer.js:57-59 |
| `numberText` | numbering | 文字列 | `''` | T | プリセットの `numberArea` に描く駅番号 | NumIconObj.js:16, NumIconDrawer.js:60-62 |
| `lineColor` | numbering | 色文字列 | `''` | T | プリセットの `id="lineColor"` 要素の `fill` に設定（空でも設定される） | NumIconObj.js:17, NumIconDrawer.js:52-55 |
| `outlineWidth` | numbering | 数値 | 0 | T（展開後 parseFloat） | 0 以下ならプリセットの `id="outline"`（`<svg>` 直下）を除外。正なら `stroke-width = outlineWidth×2 ÷ 平均スケール`（出力座標で外側に outlineWidth px 見える太さ） | NumIconObj.js:18, NumIconDrawer.js:43-45, 82-84 |
| `lcd-minComRatio` | numbering | 数値 0〜1 | 0 | L | 配置圧縮時の最小比率（自然サイズ×比 を下回らない）。縮小のみで拡大しない | NumIconObj.js:32-39, LcdPartsObj.js:33-34 |
| `lcd-flex` | numbering | — | — | — | **効かない**（常に正方形維持の縮小のみ） | NumIconObj.js:30-39 |
| `shadowId` | numbering | — | — | — | **未対応**（コメントで明示的にスキップ） | Drawer.js:462 |
| `lcd-color` / `data-style` | numbering | — | — | — | 読まない | — |
| 共通 | numbering | `visible` `isDraw` `lcd-holAlign` `lcd-verAlign` `transform` 等 | — | E/L | 1.4節と同じ | NumIconObj.js:81-86 |

### 4.2 プリセット

- キーは `iconPresets/{key}.svg`（サイトルート `/iconPresets/`）のファイル名。`N_*` がナンバリング用、`I_*` が路線アイコン用。現存: `N_JR_central` `N_JR_east` `N_JR_hokkaido` `N_JR_kyusyu` `N_JR_shikoku` `N_JR_west` `N_round_normal` `N_sapporo` `N_tokyo_subway` `N_tokyu`（`public/iconPresets/`）。
- 読み込むキーの決め方:
  - Drawer 単体デバッグ（`index.html`）: `numIconPresetKeys.json`（`["N_tokyu","N_tokyo_subway","N_JR_central"]`）のキーだけ（index.html:240-249）。
  - 本番（`display.html` / `LcdSimulator/index.html`）: settings の `stationList[].numIcon.presetKey` / `numIconNext.presetKey` / `transfers[].station.type` / 運用の `destinationNumIconKey` から重複なしで収集（display.html:286-294）。**テンプレート側に書いたリテラルのキーは収集されない**ので、読み込まれていないキーは「見つかりません」エラーで描かれない。
- 変数の典型: `lcd-numKey="#{whole.nowStation.numIcon.presetKey}"`、`symbolText="#{…numIcon.symbol}"`、`numberText="#{…numIcon.number}"`、`lineColor="#{…numIcon.color}"`（drawParams 側のオブジェクトは `{isDraw, presetKey, symbol, number, color}`。ProgressController.js:417-436, 976）。

プリセット SVG の構造（NumIconDrawer.js:19-86、例 `public/iconPresets/N_tokyu.svg`）:
- ルート `<svg viewBox="x y w h">`（**viewBox 必須・空白区切り**）。この座標系を枠の正方形に非一様スケールで写す。
- `<svg>` 直下の子のうち: `<data>` は描かない（一覧用初期値）／`id="symbolArea"`・`id="numberArea"` は textBox と同じ属性（`x y width height data-style lang axis spacing base transform data-text-height-ratio`、`data-style` 必須）で文字を描く枠／`id="outline"` は outlineWidth で制御／それ以外はそのまま描く。
- `id="lineColor"`（最初の1個、入れ子も可）の fill を差し替え。

```xml
<rect lcdParts="numbering"
      lcd-numKey="#{whole.nowStation.numIcon.presetKey}"
      symbolText="#{whole.nowStation.numIcon.symbol}"
      numberText="#{whole.nowStation.numIcon.number}"
      lineColor="#{whole.nowStation.numIcon.color}"
      outlineWidth="5"
      isDraw="whole.nowStation.numIcon.isDraw"
      x="482" y="152" width="163" height="162" fill="#99999930" />
```

---

## 5. lcdParts="mulShadow" と shadowId（MulShadowUtil）

### 5.1 定義側（lcdParts="mulShadow"）

| 属性名 | 対象 | 型・取りうる値 | 既定値 | 変数・式 | 意味 | 根拠 |
|---|---|---|---|---|---|---|
| `shadowId` | mulShadow | 文字列ID | なし（無いと登録されない） | L | 影の名前 | MulShadowUtil.js:198, 204 |
| `fill` | mulShadow | `url(#グラデーションID)` | なし（無いと登録されない） | L | 影の濃淡を表す `<linearGradient>` の参照。url 以外の値は登録はされるが適用時に無視 | MulShadowUtil.js:199, 82-85 |
| `x` `y` `width` `height` | mulShadow | 数値 | 0 | L | グラデーションを当てる範囲（objectBoundingBox の基準矩形） | MulShadowUtil.js:200-203 |
| `style` 等その他 | mulShadow | — | — | — | 読まない。実例の `style="mix-blend-mode: multiply;"` は素の SVG をブラウザで見たときの見た目用 | — |

- タグ名は問わない（実例は `<rect>`）。mulShadow 要素自体は**出力されない**（オブジェクト化しない）（Drawer.js:360, 375, 431 / ArrangeObj.js:151 / SlotObj.js:69, 267）。
- 子要素は持たない（読まない）。
- 参照先 `<linearGradient>` は header / body SVG の `<defs>` から集めた defs の中で `querySelector('#id')` で探す（Drawer.js:322-323, MulShadowUtil.js:84）。グラデーションから読むのは:
  - `x1 y1 x2 y2`: 小数または `%` を 0〜1 とみなし、mulShadow 矩形に対する相対座標として絶対座標化（**常に objectBoundingBox として解釈**）（MulShadowUtil.js:36-41, 88-91）
  - 子 `<stop>` の `offset`（小数 / %）、`stop-color`（`#RRGGBB` `#RGB` `rgb()` `rgba()` のみ。未指定は `#000000`。それ以外の形式の stop は捨てる）、`stop-opacity`（既定 1）（MulShadowUtil.js:93-99, 6-33）
  - `gradientUnits` `gradientTransform` `spreadMethod` `href` と stop の `style` は読まない
- スコープ: SVG ルート直下、`group` / `arrange` / `slot` の直下の子から集める。同じ階層の**どこに書いてもよい**（先に全子要素から集めてから処理）。親で集めたものに子階層のものをマージ（同名は内側優先、同じ階層での重複は後勝ち）（Drawer.js:356-357, 413-419 / ArrangeObj.js:140-146 / MulShadowUtil.js:194-207）。

### 5.2 参照側（shadowId 属性）

- 書式: `shadowId="inner, outer"`（カンマ区切り、前後空白除去、存在しないIDは無視）（MulShadowUtil.js:210-216）。複数指定時は順に乗算し、**先頭の影のグラデーション軸**を出力グラデーションの軸にする（他の影は軸へ射影して合成）（MulShadowUtil.js:104-128）。
- 書ける要素と効き方:

| 書く要素 | 効き方 | 根拠 |
|---|---|---|
| `arrange` / `slot` | 配下（子孫）の `static` に適用 | Drawer.js:464-505, ArrangeObj.js:89-96, SlotObj.js:223 |
| `group` | 配下の子孫に伝播（Drawer 経路・ArrangeObj 経路とも） | Drawer.js:420-428, ArrangeObj.js:153-161 |
| `static` | 自身（`<g>` なら配下の図形すべて）に適用。自身の指定が親より優先 | Drawer.js:440-446 |
| arrange/slot 配下の子要素で `shadowId=""` | その子孫で影を**無効化** | ArrangeObj.js:153-161, SlotObj.js:78-85 |
| `textBox` | ルート/group 配下のみ実装あるが実質効かない（不明点参照）。arrange/slot 配下は未実装 | Drawer.js:448-457 |
| `numbering` / `text` | 未対応 | Drawer.js:458-463 |

### 5.3 適用の計算（MulShadowUtil.js:73-190）

- 対象は `rect` `circle` `ellipse` `polygon` `polyline` `line` `path` のみ（`text` `image` `use` 等は対象外）（182）。
- 図形の `fill` **属性**が `#RRGGBB` / `#RGB` / `rgb()` / `rgba()`（α は無視）のときだけ適用。`url()`・`none`・色名・未指定・CSS の fill は対象外（74-77）。`stroke` は変えない。
- 各 offset で `結果 = 元の色 × (α×影色 + (1−α))` を影ごとに逐次乗算（CSS multiply 相当）（150-155）。
- 結果を `gradientUnits="userSpaceOnUse"` の新しい `<linearGradient id="_mulShadow_N">` として defs に追加し、図形の fill をそれに置き換える（160-177）。lcd-color 適用後に行う（ArrangeObj.js:91-95）。

```xml
<defs>
  <linearGradient id="innerGradient" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="rgb(255, 255, 255)" />
    <stop offset="100%" stop-color="rgb(158, 158, 158)" />
  </linearGradient>
</defs>
<g lcdParts="arrange" arrange-axis="x" shadowId="inner">
  <rect lcdParts="arrangeArea" x="0" y="721" width="1920" height="87" />
  <rect lcdParts="static" x="0" y="721" width="1920" height="87" fill="#00a0e9" />
  <rect lcdParts="static" shadowId="" x="0" y="721" width="100" height="87" fill="#ff0000" /><!-- 影なし -->
</g>
<rect lcdParts="mulShadow" shadowId="inner" x="0" y="721" width="1920" height="87"
      fill="url(#innerGradient)" style="mix-blend-mode: multiply;" />
```
（実例: pageInput/tokyu/body/defaultLineSVG.svg:55, 171, 183）

---

## 6. lcd-color

| 項目 | 仕様 | 根拠 |
|---|---|---|
| 値の文法 | 0節 P 形式。`#…` `rgb(` `rgba(` `hsl(` `hsla(` `url(` 始まりはリテラル、`$…` は args、それ以外は drawParams パス。結果が配列なら先頭要素（ArrangeObj 内の `group`+`groupArea` のみ配列で色ごとに複製展開） | StaticObj.js:51-58, ArrangeObj.js:163-175 |
| textBox | `data-style.fill` を上書き → CSS `fill` として text に効く | TextBoxObj.js:29-34 |
| static（単一要素） | 要素の `fill` 属性を上書き | StaticObj.js:62-69 |
| static（`<g>`） | 配下の図形（rect/circle/ellipse/polygon/polyline/line/path）すべての `fill` 属性を上書き | StaticObj.js:72-81 |
| group | 配下を複製し、図形の `fill` に再帰適用。内側の要素の `lcd-color` が優先。親 group の色は子 static/group へ伝播（colorOverride） | Drawer.js:400-412, StaticObj.js:85-101, ArrangeObj.js:97-120 |
| 効かないもの | `stroke`, `stop-color`, `<text>` 要素（static 内の生 text）, `numbering`, `text`(TextBlockObj)。textBox は親 group の色を継承しない | 上記各所 |

---

## 7. IconDrawer と iconDict（文中アイコンの参照先）

- テンプレートから iconDict を直接参照する属性はない。**参照は lcdText（あるいは drawParams の文字列値）中の `:キー:` だけ**（2節）。
- iconDict の出所: 本番は `settings.iconDict`（display.html:342-343, LcdSimulator/index.html:490-491）、Drawer 単体デバッグは `iconList.json`（index.html:247）。
- 構造: `{ キー: 値 }`。値は2種類（TextDrawer.js:279-302）:
  1. **文字列**: `<image href>` にそのまま入れる（`iconList.json` は全25キーが `data:image/png;base64,…` または `data:image/svg+xml;base64,…`。キー例 `shin` `D` `H` `O` `G` `N` `S` `M` `A` `T` `C` `tr` `sub` …）。幅＝ユニット幅、高さ＝枠高さ（preserveAspectRatio 指定なし＝既定の meet）。
  2. **オブジェクト** `{presetType, symbol, color}`: IconDrawer.createIcon で描く。
- IconDrawer.createIcon（IconDrawer.js:29-86）:
  - `presetType` 空なら描かない。プリセット未読込なら警告して描かない。
  - プリセット `iconPresets/{presetType}.svg`（`I_*`）。viewBox 既定 `0 0 225 225`。
  - `<svg>` 直下の `<data>` は描かない、`id="symbolArea"` は textBox 相当の枠として `symbol` を描く（`data-style` 必須）、`id="lineColor"`（入れ子可、最初の1個）の fill を `color` に（color が空なら変えない）。`numberArea` / `outline` の特別扱いはない。
  - viewBox → ユニット矩形（幅＝ユニット幅、高さ＝枠高さ）へ非一様スケール。
- 本番で読み込む `I_*` プリセットは iconDict のオブジェクト値の `presetType` から収集（display.html:298-302）。

---

## 8. 属性の変数・式の可否まとめ

| 属性 | パーツ | 形式 |
|---|---|---|
| `lcdText` | textBox, text | T（`#{パス}` / `#{$引数}`） |
| `lcd-numKey` `symbolText` `numberText` `lineColor` `outlineWidth` | numbering | T |
| `lcd-color` | textBox, static, group | P（生パス / `$引数` / 色リテラル） |
| `visible` `isDraw` | 全パーツ | E（式） |
| `data-style` | textBox, textLine | L（JSON。中で変数不可。文字色だけ lcd-color で上書き可） |
| `x` `y` `width` `height` `lang` `axis` `spacing` `base` `data-text-height-ratio` `lcd-flex` | textBox | L |
| `interval` `breakType` `lcd-holAlign` `lcd-verAlign` | text | L |
| `shadowId` `fill`(mulShadow) | mulShadow ほか | L |

文書（doc/lcdPartsObjectSpec.md:95-105）には「`$引数名` はすべての属性値で置換対象（例 `lcdText="$stations.name"`）」とあるが、**コードにそのような置換はない**。lcdText で引数を使うには `#{$stations.name}` と書く必要がある。

---

## 不明点・注意

### コードと文書・実例の食い違い

1. **`data-textHeightRatio`（実例）と `data-text-height-ratio`（コード）**: tokyu の defaultLineSVG.svg / overLineSVG.svg の2件は `data-textHeightRatio="0.95"` と書いているが、コードは `data-text-height-ratio` しか読まない（TextBoxObj.js:75, TextBlockObj.js:37, TextDrawer.js:28）。SVG は DOMParser（image/svg+xml）で読むため属性名は大文字小文字を区別し、実例の指定は**無視されている**（比率 1 で描画）。
2. **縦書きの `base`**: 実例は `base="top"` を指定しているが、createByAreaVertical は `base` を受け取るだけで使わず、常に下揃え（TextDrawer.js:154-175）。
3. **lcdParts 名**: doc/lcdParts.md はナンバリングを `numberingIcon` と書くが、コードは `numbering`（Drawer.js:461, ArrangeObj.js:87）。doc にも `text` / `textArea` / `textLine` / `mulShadow` / `shadowId` / `lcd-color` / 文中アイコン記法の記述はない。
4. doc/lcdParts.md の「`lcdText` は numberingIcon でも使う」は誤り。numbering は `symbolText` 等の個別属性を使う。
5. doc/lcdParts.md の `lcd-verAlign` 値は `top/middle/bottom` だが、TextBlockObj（text）は `center` を見る（`middle` は top 扱いになる）（TextBlockObj.js:121-127）。
6. `manuals/API.md` の `load(drawParams, iconList, numIconPresets, headerSVG, bodySVGMap)` は古い。実装は `load(drawParams, iconList, numIconPresets, iconPresets, headerSVG, bodySVGMap)`（Drawer.js:13）。
7. `data-basePoint` はテンプレート実例にあるが Drawer では未使用（旧実装 `public/js/functinons.js` のみ）。

### バグらしき挙動

8. **Drawer 単体デバッグ `index.html` の load 呼び出しの引数が1つ足りない**（index.html:254 は5引数、Drawer.js:13 は6引数）。headerSVG が iconPresets に、bodySVGMap が headerSVG に入る。本番の LcdSimulator.js:31-38 は6引数で正しい。
9. **縦書きで `spacing` を省略すると NaN**: TextBoxObj は `parseFloat(null)`=NaN を渡し、既定値 5 は `null` のときしか効かないため、2文字目以降の y が NaN になる（TextBoxObj.js:72, TextDrawer.js:154-155）。エディタでは縦書き時に `spacing` を必須にするのが安全。
10. **textBox の shadowId は実質効かない**: Drawer は生成直後の `obj._element` に影を適用するが、(a) 対象は図形タグのみで `<text>` は対象外、(b) `lcd-flex` が既定 true の textBox は getElement のたびに再描画して `_element` を作り直すため適用結果が捨てられる（Drawer.js:454-455, TextBoxObj.js:124-129）。arrange/slot 配下では適用処理自体がない。
11. **`shadowId=""` の意味が経路で違う**: arrange/slot の子では「影を無効化」（hasAttribute 判定）、Drawer のルート/group 経路の static では空文字が偽扱いになり親の影を**継承**する（Drawer.js:441-443 vs ArrangeObj.js:155-160）。
12. **lcd-color 付き group 内の mulShadow が壊れる可能性**: group の lcd-color は配下の複製に対し図形の fill を上書きした後で mulShadow を収集する（Drawer.js:405-415, ArrangeObj.js:111-117）。mulShadow が `<rect>` だと fill が `url(#…)` から色に置き換わり、影として機能しない。
13. **普通のコロンを含む文字列が描けない**: `:` を1つでも含むと文中アイコンモードになり、`:` が奇数個なら null（何も描かない）、偶数個なら一部がアイコンキーとして消える（TextDrawer.js:44, 180-183）。エスケープ手段なし。
14. **NumIconDrawer の symbolArea / numberArea で文字列に `:` が含まれると例外**: `this.textDrawer.create(...).element` を null チェックなしで参照（NumIconDrawer.js:57-62）。IconDrawer 側は null チェックあり（IconDrawer.js:72-73）。
15. **NumIconDrawer はプリセットの viewBox が無いと例外**（`getAttribute("viewBox").split`、NumIconDrawer.js:21）。IconDrawer は既定値あり。
16. **複数フォント指定の幅測定**: `fontFamily: "ShinGoPr6N, BIZ UDGothic"` は幅測定で `'ShinGoPr6N, BIZ UDGothic'` と全体を1つの名前として引用するため、canvas 上では指定外のフォントで測られる可能性がある（TextDrawer.js:322-325）。一方、字の高さ測定は引用なし（374）で不整合。実際の幅ずれの有無は未確認。
17. `measureCapHeightRatio` は何も描かれないと `null` を返し、フォントサイズが `height/null`＝Infinity になる（TextDrawer.js:354-355, 408）。
18. **文中アイコンモードでは `textAnchor` が効かない**（常に左詰め）が、TextBoxObj のデバッグ枠は textAnchor に応じてずらすため、デバッグ表示と実描画がずれる（TextBoxObj.js:149-158, TextDrawer.js:258）。また `data-text-height-ratio` はアイコンなしの文字列では効かない。
19. **TextBlockObj の breakType="1" は文字単位折り返し**で、英単語の途中や `:M:` のようなアイコン記法の途中でも切る。アイコン記法を含む行の幅測定は記法文字列そのものの幅で行う（TextBlockObj.js:72-103）。
20. numbering の `lineColor` が空でも `fill=""` を設定する（NumIconDrawer.js:52-55）。IconDrawer は空なら変えない。

### 不明（コードからは確定できない）

21. mulShadow の新グラデーションは `userSpaceOnUse`・テンプレート上の絶対座標で作られる。arrange/group の縮小・移動でラッパー `<g transform>` が付いた図形では、グラデーションも一緒に変換されるため影の位置が mulShadow 矩形とずれる可能性があるが、実機で確認していない。
22. `TextDrawer` のコンストラクタは `numIconDrawer` を保持するが、TextDrawer 内で使う箇所はない（TextDrawer.js:5）。文中にナンバリングを埋め込む記法は存在しない。
