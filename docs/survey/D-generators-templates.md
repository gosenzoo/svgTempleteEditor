# 調査D: 生成部品（generate）・実テンプレート全数調査・付随リソース

- 調査対象（読み取りのみ）: `C:\document\dev\trainLCD_claude\trainLCD_claude\public\Drawer`
- 以下、パスは特記なければ `public/Drawer/` からの相対パス。根拠は `ファイル:行`。
- 方針: コードを正とし、`doc/`・`manuals/` は補助扱い。推測は書かず、不明点・食い違いは末尾の「不明点・注意」に分けた。

---

## 1. 生成部品（`lcdParts="generate"`）

### 1.1 処理の流れ

| 段階 | 内容 | 根拠 |
|---|---|---|
| 構築 | `Drawer._buildNode` で `lcdParts === 'generate'` のとき `new GenerateObj(element, drawParams, textDrawer)`。作ったものを `_generateObjs` に覚える | `src/main/Drawer.js:506-511` |
| isDraw | `_buildNode` の先頭で `isDraw` を drawParams だけで静的評価（args は `{}`）。false ならツリーに入れない | `src/main/Drawer.js:388-392` |
| 関数の取得 | `genfunc` 属性の名前で `GENERATORS[name]` を引く。無ければ警告して何も描かない | `src/objects/GenerateObj.js:11-16` |
| 引数 | `genfunc-params` 属性を `JSON.parse`（属性なしは `'{}'`）。失敗したら警告して描かない | `src/objects/GenerateObj.js:18-23` |
| 展開・呼び出し | `generator(GenerateObj.expandParams(params, drawParams), { textDrawer })`。例外は警告して描かない | `src/objects/GenerateObj.js:24-29` |
| 出力 | 返った `<g>` をそのまま出す（拡大縮小・移動なし）。`visible` が偽なら `style.visibility='hidden'`。`transform` 属性があればラッパー `<g transform>` で包む | `src/objects/GenerateObj.js:66-77`、`src/objects/LcdPartsObj.js:42,74-80` |
| 言語切替 | 作り直さず `visible` の変化だけ反映 | `src/objects/GenerateObj.js:80-82` |
| 後始末 | 次の `draw()` の始めに `obj.cleanup()` → 返された要素の `__cleanup()`（入線アニメのタイマー停止） | `src/main/Drawer.js:325-327`、`src/objects/GenerateObj.js:60-62` |

**置ける場所**: `GenerateObj` を作るのは `Drawer._buildNode` だけ（`src` 全体を grep して他に `generate` を扱う箇所なし）。`_buildNode` は `<svg>` 直下と `lcdParts="group"` の中を再帰する（`Drawer.js:397-437`）。`ArrangeObj._createChildObj`・`SlotObj` の子生成には `generate` の分岐がない（`src/objects/ArrangeObj.js:79-120`、`src/objects/SlotObj.js:210-235`）ため、**arrange / slot の配下に置いた generate は捨てられる**（`doc/lcdParts.md:122` の記述と一致）。

**generate 要素で効く属性**（基底 `LcdPartsObj` が読むもののうち出力に関係するもの）: `isDraw`、`visible`、`lcd-animType`・`lcd-kuruTop`・`lcd-kuruBottom`（visible 変化のアニメーション）、`transform`。`shadowId`・`lcd-color` は generate には適用されない（`Drawer.js:506-511` に処理なし）。

### 1.2 genfunc に指定できる関数名

`GENERATORS` のキーがすべて（`src/generators/generators.js:280-321`）。同じ表が `window.lcdGenerators` にも出る（`generators.js:325`。エディタ側 `app/modules/loadGenerators.client.ts` が利用）。

| genfunc | 実体 | 既定値の合成 | 根拠 |
|---|---|---|---|
| `rail` | `createRail({...RAIL_DEFAULTS, ...params})` | 浅いマージ | `generators.js:282` |
| `platform` | `createPlatform({...PLATFORM_DEFAULTS, ...params})` | 浅いマージ（`colors` も丸ごと置換） | `generators.js:285` |
| `train` | `createTrain` または `createTrainApproach` を包む独自処理 | 浅いマージ＋`highlight` だけ1段マージ | `generators.js:291-320` |

### 1.3 genfunc-params の変数参照規則（`GenerateObj.expandParams`）

`src/objects/GenerateObj.js:36-57`

| 値の形 | 結果 | 根拠 |
|---|---|---|
| 文字列で、**値全体が** `/^#\{([^}]+)\}$/` に一致（前後に空白や他の文字があると不一致） | `LcdPartsObj.resolveDrawParam(中身.trim(), drawParams)` の値を**型を変えずに**渡す（数値・真偽値・配列・オブジェクト・null）。結果が `undefined` なら `OMIT`＝そのキーを渡さない（＝関数の既定値が使われる） | `GenerateObj.js:38-42` |
| 文字列で `#{` を含むがそれ以外 | `LcdPartsObj.resolveTemplate(value, drawParams, {})` で文字列に埋め込む。見つからない参照は空文字 | `GenerateObj.js:43`、`LcdPartsObj.js:143-153` |
| `#{` を含まない文字列・数値・真偽値・null | そのまま | `GenerateObj.js:43,56` |
| 配列 | 各要素を同じ規則で展開し、`OMIT` の要素は取り除く | `GenerateObj.js:45-47` |
| オブジェクト | 各値を同じ規則で展開し、`OMIT` のキーは取り除く | `GenerateObj.js:48-55` |

参照トークンの解決（`resolveDrawParam`）はドット記法とブラケット記法（`a.b[0]`）に対応（`LcdPartsObj.js:106-139`）。

注意点（コードから確定できること）:
- **`$引数` は使えない**。全体一致は `resolveDrawParam` のみ呼び（`$` を特別扱いしない）、部分一致は args に `{}` を渡す（`GenerateObj.js:40,43`）。コンストラクタも `super(svgDom, drawParams, {}, null)`（`GenerateObj.js:7`）。よって関数定義（funcDef）や `lcd-arg` の引数を genfunc-params に渡す手段はない。
- **`null` は既定値を上書きする**。マージは `{...DEFAULTS, ...params}` で、関数側の分割代入の既定値は `undefined` のときしか効かない。例: `"carLabels": null` は号車番号を描かない指定として実テンプレートで使われている（`pageInput/tokyu/body/platform.svg:63`）。
- 部分一致で数値を埋めると**文字列**になる（`resolveTemplate` は `String(val)`、`LcdPartsObj.js:151`）。

### 1.4 `rail`（線路1本）の引数

`createRail`（`src/generators/createRail.js:2-176`）。既定値列は `RAIL_DEFAULTS`（`generators.js:7-26`）。括弧内は `createRail` 自体の分割代入の既定値（RAIL_DEFAULTS に同名キーがあるため通常は使われない）。

| 引数 | 型 | 既定値 | 意味 | 根拠 |
|---|---|---|---|---|
| `railWidth` | number | 20 | 2本のレールの代表点の間隔 | `generators.js:8`、`createRail.js:126-128` |
| `railThickness` | number | 6 | レール矩形の高さ | `generators.js:9`、`createRail.js:133-134` |
| `numSleepers` | number | 64 | 枕木の本数（2未満は例外） | `generators.js:10`、`createRail.js:33` |
| `sleeperWidth` | number | 10 | 枕木の幅 | `generators.js:11` |
| `sleeperDepth` | number | 45 | 枕木の奥行（上面の縦方向の長さ） | `generators.js:12`、`createRail.js:72` |
| `sleeperHeight` | number | 4 | 枕木前面の高さ（0以下は例外） | `generators.js:13`、`createRail.js:34` |
| `vanishY` | number | -3000 | 消失点Y（`anchorY` からの相対） | `generators.js:14`、`createRail.js:48` |
| `railHeight` | number | 4 | レール前面の高さ | `generators.js:15`、`createRail.js:132,159-161` |
| `drawWidth` | number | 1920 | 描画幅（0以下は例外）。消失点Xは `drawWidth/2` | `generators.js:16`、`createRail.js:32,50` |
| `anchorX` | number | 0 (0) | 配置X | `generators.js:17`、`createRail.js:63` |
| `anchorY` | number | 837 (0) | 配置Y（枕木前面の上端がここに来る） | `generators.js:18`、`createRail.js:63,93-95` |
| `railMidOffset` | number | 3 (0) | レール中間ラインを枕木中央から下へずらす量 | `generators.js:19`、`createRail.js:124` |
| `railOutlineWidth` | number | 1 (1) | レール上端の輪郭線の太さ（0以下で描かない） | `generators.js:20`、`createRail.js:146` |
| `colorSleeper` | color | `#cfcfcfff` (`#d9d9d9`) | 枕木上面 | `generators.js:21`、`createRail.js:114` |
| `colorSleeperSide` | color/null | `#9e9e9eff` (null) | 枕木前面・側面。null なら `colorSleeper` を0.85倍に暗くした色（6桁16進のみ対応） | `generators.js:22`、`createRail.js:36-45` |
| `colorRail` | color | `#cfcfcfff` (`#d9d9d9`) | レール本体 | `generators.js:23`、`createRail.js:142` |
| `colorRailFront` | color | `#505050ff` (`#8c8c8c`) | レール前面 | `generators.js:24`、`createRail.js:167` |
| `colorRailOutline` | color | `#6e6e6eff` (`#000000`) | レール上端の輪郭線 | `generators.js:25`、`createRail.js:152` |
| `sleepersBaseY` | number | （なし） | 枕木底面のローカルY。数値でなければ `max(anchorY+vanishY+200, railThickness*2)` | `createRail.js:21,55-59` |

出力: `<g transform="translate(anchorX, anchorY-baseY)">` の中に `rect`・`polygon`・`line`（`createRail.js:62-63`）。

### 1.5 `platform`（ホーム）の引数

`createPlatform`（`src/generators/createPlatform.js:2-390`）。既定値は `PLATFORM_DEFAULTS`（`generators.js:29-60`）。

| 引数 | 型 | 既定値 | 意味 | 根拠 |
|---|---|---|---|---|
| `width` | number | 1828 | ホームの幅 | `generators.js:30`、`createPlatform.js:42-43` |
| `depth` | number | 260 | 上面の奥行（Y方向の長さ） | `generators.js:31`、`createPlatform.js:44-45` |
| `vanishX` | number | 960 | 消失点X（ホームのローカル座標） | `generators.js:32`、`createPlatform.js:26` |
| `vanishY` | number | -2800 | 消失点Y（ホームのローカル座標） | `generators.js:33` |
| `foothHeight` | number | 15 | 足場前面の高さ（綴りは `footh`） | `generators.js:34`、`createPlatform.js:41,56` |
| `outlineWidth` | number | 2 | 外枠の線の太さ | `generators.js:35`、`createPlatform.js:293` |
| `yellowWidth` | number | 6 | **未使用**（「未描画」とコメント） | `generators.js:36`、`createPlatform.js:8` |
| `yellowOffset` | number | 14 | **未使用** | `generators.js:37`、`createPlatform.js:8` |
| `yellowDashLength` | number | 20 | **未使用** | `generators.js:38`、`createPlatform.js:8` |
| `baseShadowHeight` | number | 10 | 台座上部の影の高さ | `generators.js:39`、`createPlatform.js:252` |
| `baseBodyHeight` | number | 33 | 台座の高さ | `generators.js:40`、`createPlatform.js:226` |
| `baseBlurLength` | number | 10 | 台座下端のフェード長 | `generators.js:41`、`createPlatform.js:232` |
| `baseOffset` | number | 4 | 台座の左右の内側オフセット | `generators.js:42`、`createPlatform.js:223-225` |
| `anchorX` | number | 46 | 基準点X | `generators.js:43`、`createPlatform.js:385` |
| `anchorY` | number | 737 | 基準点Y | `generators.js:44`、`createPlatform.js:386` |
| `referencePos` | `"front"` / `"back"` | `"front"` | 基準点。front=足場前面の下底左端、back=上面の奥側左端（D）。台形の作り方も変わる | `generators.js:45`、`createPlatform.js:40-54,378-384` |
| `colors` | object | 下表 | 色一式。**浅いマージなので一部だけ書くと残りが undefined になる** | `generators.js:46-53`、`generators.js:285` |
| `colors.topFill` | color | `#e6e6e6ff` | 上面 | `createPlatform.js:109,272` |
| `colors.frontFill` | color | `#a9a9a9ff` | 足場前面 | `createPlatform.js:283` |
| `colors.outline` | color | `#333333` | 外枠 | `createPlatform.js:174,351,357` |
| `colors.baseBody` | color | `#858585ff` | 台座（グラデーション） | `createPlatform.js:76-84` |
| `colors.baseShadow` | color | `#6f6f6fff` | 台座上部の影 | `createPlatform.js:253` |
| `colors.yellow` | color | `#ffdd00` | **未使用** | `createPlatform.js:12`（参照箇所なし） |
| `hideTop` | boolean | true (false) | 上面の奥側の辺を描かず、フェードさせる | `generators.js:54`、`createPlatform.js:265,297` |
| `hideBottom` | boolean | false (false) | 足場前面・台座・前面枠を描かない | `generators.js:55`、`createPlatform.js:239,277,311` |
| `platformEdgeFadeLen` | number | 20 (0) | 上面の塗りのフェード長（0以下でフェードなし） | `generators.js:56`、`createPlatform.js:265-270` |
| `platformEdgeFadeStart` | number | 10 (0) | 上面フェードの開始オフセット | `generators.js:57` |
| `outlineFadeLen` | number | 20 (0) | 外枠のフェード長 | `generators.js:58`、`createPlatform.js:336` |
| `outlineFadeStart` | number | 5 (0) | 外枠フェードの開始オフセット | `generators.js:59` |

出力: `<g transform="translate(tx,ty)">` の中に `<defs>`（`linearGradient` の id は `grad-base-body-<乱数>` など毎回ランダム）、`rect`・`path`（`createPlatform.js:60-71,370-387`）。

### 1.6 `train`（車両の編成）の引数

`generators.js:291-320` で前処理してから `createTrain`（`src/generators/createTrain.js:2-461`）を呼ぶ。既定値は `TRAIN_DEFAULTS`（`generators.js:63-113`）。

#### train 固有（generators.js が取り出してから残りを createTrain に渡す）

| 引数 | 型 | 既定値 | 意味 | 根拠 |
|---|---|---|---|---|
| `approach` | boolean | false | true で入線アニメーション（`createTrainApproach`） | `generators.js:292,305-313` |
| `highlightMixColor` | color | `""` | 空でなければ強調号車4色（`colorSideFace`/`colorMainFace`/`colorTopFace`/`colorEdges`）を OKLCH で合成（明るさは元色、色相・彩度はこの色） | `generators.js:292,296-300`、`colorChanger.js:93-118` |
| `lineLabel` | object/null | null | `{lineIcon, name, eng}` があり textDrawer があれば列車の上に路線名を描く。位置計算に `wholeLength` を使う | `generators.js:292,318,251-277` |
| `lineLabel.lineIcon` | string | `""` | アイコン文字列（TextDrawer のアイコン記法） | `generators.js:253` |
| `lineLabel.name` | string | `""` | 上段（日本語）の路線名 | `generators.js:254` |
| `lineLabel.eng` | string | `""` | 下段（英語）の路線名 | `generators.js:255` |
| `stopDuration` | number | 10 | 停車表示の秒数（approach 時） | `generators.js:117,307` |
| `slideOffset` | number | 1920 | 画面外からの距離 px | `generators.js:118,308` |
| `slideSpeed` | number | 1200 | 速度 px/s。入線時間 = `max(0.05, slideOffset/max(1,slideSpeed))` | `generators.js:119,139,309` |
| `easing` | string | `cubic-bezier(0.3, 0.5, 0.7, 1)` | 入線の CSS イージング | `generators.js:120,310` |

#### createTrain の引数

| 引数 | 型 | 既定値（TRAIN_DEFAULTS） | createTrain 側既定 | 意味 | 根拠 |
|---|---|---|---|---|---|
| `carLength` | number | 154 | なし | 1両の長さ | `generators.js:64`、`createTrain.js:63` |
| `height` | number | 66 | なし | 側面の高さ | `generators.js:65`、`createTrain.js:69` |
| `depth` | number | 30 | なし | 上面の奥行 | `generators.js:66`、`createTrain.js:66` |
| `cars` | number | 10 | なし | 両数 | `generators.js:67`、`createTrain.js:63` |
| `vanishY` | number | -2000 | なし | 消失点Y（Xは編成中央） | `generators.js:68`、`createTrain.js:75-76` |
| `gap` | number | 5 | なし | 車両間隔 | `generators.js:69` |
| `margin` | number | 40 | 40 | 内部座標の余白（最終位置は baseX/baseY で合わせるので見た目に影響しない） | `generators.js:70`、`createTrain.js:68,72` |
| `strokeWidth` | number | 2.5 | 1.5 | 側面・上面境界線の太さ（外形線は `max(1.5, strokeWidth)`） | `generators.js:71`、`createTrain.js:226,331` |
| `colorSideFace` | color | `#a9a9a9ff` | `#666666` | 妻面（車端） | `generators.js:72`、`createTrain.js:198` |
| `colorMainFace` | color | `#d7d7d7ff` | `#999999` | 側面 | `generators.js:73`、`createTrain.js:166` |
| `colorTopFace` | color | `#efefefff` | `#c9c9c9` | 上面 | `generators.js:74`、`createTrain.js:180` |
| `colorEdges` | color | `#ffffffff` | `#e2e2e2` | 側面と上面の境界線 | `generators.js:75`、`createTrain.js:225` |
| `shadowPos` | number | 10 | 10 | 影の下端の位置（底辺から下へ） | `generators.js:76`、`createTrain.js:98` |
| `shadowDepth` | number | 30 | 24 | 影の奥行 | `generators.js:77`、`createTrain.js:99` |
| `shadowColor` | color | `rgba(0,0,0,1)` | `rgba(0,0,0,0.18)` | 影の色 | `generators.js:78`、`createTrain.js:111` |
| `baseX` | number | 1750 | 0 | 基準点X | `generators.js:79`、`createTrain.js:344` |
| `baseY` | number | 818 | 0 | 基準点Y（側面の底辺） | `generators.js:80`、`createTrain.js:345` |
| `baseMode` | `"left"`/`"right"` | `"right"` | `"left"` | 基準点を編成の左端/右端にする。approach の入線方向にも使う（right なら左から入る） | `generators.js:81`、`createTrain.js:342`、`generators.js:145-146` |
| `highlightCarId` | number/null | 0 | null | 強調する号車の添字（0始まり）。範囲外・非数値なら強調なし | `generators.js:82`、`createTrain.js:121-124` |
| `highlight` | object | 下表 | `{}` | 強調号車の形と色。**初期値と1段マージ**（一部指定可） | `generators.js:83-90,295` |
| `highlight.height` | number | 90 | `height` | 強調号車の高さ | `createTrain.js:59` |
| `highlight.depth` | number | 30 | `depth` | 強調号車の奥行 | `createTrain.js:60` |
| `highlight.colorSideFace` | color | `#313131ff` | `colorSideFace` | | `createTrain.js:154` |
| `highlight.colorMainFace` | color | `#4e4e4eff` | `colorMainFace` | | `createTrain.js:155` |
| `highlight.colorTopFace` | color | `#7d7d7dff` | `colorTopFace` | | `createTrain.js:156` |
| `highlight.colorEdges` | color | `#a4a4a4ff` | `colorEdges` | | `createTrain.js:157` |
| `highlightBlinkMs` | number | 500 | 800 | 強調の点滅の半周期 ms（SMIL `dur` = 2倍） | `generators.js:91`、`createTrain.js:436` |
| `animate` | boolean | false | false | **常に false に上書きされるため無効** | `generators.js:92,154,166,315` |
| `animStartX` | number | 300 | null | **無効**（animate 専用） | `generators.js:93`、`createTrain.js:349` |
| `animInitialSpeed` | number | 1200 | 800 | **無効**（animate 専用） | `generators.js:94`、`createTrain.js:357` |
| `carLabels` | string[]/null | `["1".."10"]` | null | 号車番号。**長さが `cars` と一致しないと描かない** | `generators.js:95`、`createTrain.js:52-56` |
| `textDrawer` | object | ctx.textDrawer | null | 文字描画（generators.js が `ctx.textDrawer` を入れる。params で上書きは可能だが JSON では意味がない） | `generators.js:301` |
| `labelHeightNormal` | number | 76 | 20 | 号車番号の高さ | `generators.js:96`、`createTrain.js:260` |
| `labelHeightHighlight` | number | 105 | 24 | 強調号車の番号の高さ | `generators.js:97` |
| `labelBottomOffset` | number | -10 | -10 | 番号下端 = 底辺 + この値 | `generators.js:98`、`createTrain.js:261` |
| `labelWidth` | number | 120 | 80 | 番号の幅（車両中央に置く） | `generators.js:99`、`createTrain.js:263` |
| `labelStyleNormal` | object | `{fill:"#000000", fontFamily:"sans-serif", fontWeight:"bold", textAnchor:"middle"}` | `{}` | 番号の書式（TextDrawer の styleJson）。**丸ごと置換** | `generators.js:100-105`、`createTrain.js:265-270` |
| `highlightLabelFill` | color | `#ffffffff` | `#ffffffff` | 強調号車の番号の点滅色 | `generators.js:106`、`createTrain.js:276-282` |
| `drawLine` | boolean | true | false | 側面の帯を描く | `generators.js:107`、`createTrain.js:236` |
| `lineThickness` | number | 12 | 10 | 帯の太さ（0以下で描かない） | `generators.js:108`、`createTrain.js:237-244` |
| `lineOffset` | number | 0 | 0 | 帯の下辺 = 底辺 − この値 | `generators.js:109`、`createTrain.js:246` |
| `highlightLineThickness` | number | 12 | 10 | 強調号車の帯の太さ | `generators.js:110` |
| `highlightLineOffset` | number | 0 | 0 | 強調号車の帯の位置 | `generators.js:111` |
| `lineColor` | color | `#ff4d4dff` | `#ff4d4dff` | 帯の色 | `generators.js:112`、`createTrain.js:251` |
| `wholeLength` | number | （なし） | （使わない） | `lineLabel` の中央寄せにだけ使う編成全長。createTrain は計算しないので**呼び出し側が渡す必要あり** | `generators.js:272-274` |

出力:
- approach=false: `<g>`（外側）＞ `createTrain` の `<g transform="translate(...)">`＞ `polygon`・`polyline`・`rect`・`animate`（強調号車の点滅、`calcMode="discrete"`）（`createTrain.js:79,105-113,160-334,375`、`createTrain.js:432-460`）。
- approach=true: 入線側と停車側の2つの編成＋`<style>`（`@keyframes` を `ktr<乱数>` で名前空間化）。停車側の `<animate>` は `begin="indefinite"` に差し替え、`setTimeout`/`setInterval` で `beginElement()` を呼ぶ。`__cleanup` でタイマー停止（`generators.js:129-248`）。
- `lineLabel` あり: `TransferWidget` で高さ80、`y = baseY - 87`、編成の中央に配置（`generators.js:251-277`）。書式は `LINE_LABEL_STYLE_TOP/BOTTOM`（BIZ UDGothic / sans-serif、白縁取り 2.5）（`generators.js:124-125`）。

### 1.7 補助ファイル

| ファイル | 役割 | 根拠 |
|---|---|---|
| `src/generators/colorChanger.js` | `combineByOKLCH(color1, gray2)`。`cssToRgb` が `document.body` に一時 span を足すため、`document.body` が必要 | `colorChanger.js:3-13,93-118` |
| `src/generators/TransferWidget.js` | アイコン＋上下2段テキストの部品。`textDrawer.create`・`getTextWidth`・`getFontSize` を使う | `TransferWidget.js:2-194` |

---

## 2. 実テンプレートの全数調査

対象: `pageInput/tokyu/` と `pageInput/JR_central/` の各8ファイル（header 1 + body 7）。数え方は Python の ElementTree で全要素・全属性を集計（コメントは除外）。tokyu と JR_central はほぼ同一（2.8節）なので、以下の件数は tokyu 8ファイルの値。

### 2.1 使われている要素名

| 要素 | 件数 | ファイル数 | 主な使われ方 |
|---|---|---|---|
| `rect` | 352 | 8 | lcdParts 部品の大半、static 配下の図形、funcCall、mulShadow |
| `g` | 140 | 8 | group / arrange / slot / generate / text / static / funcDef、static 配下の入れ子 |
| `stop` | 107 | 8 | defs 内のグラデーション |
| `linearGradient` | 29 | 8 | defs 内 |
| `polygon` | 28 | 4 | static |
| `filter` | 18 | 6 | defs 内 |
| `animate` | 14 | 3 | static の配下だけ |
| `path` | 13 | 3 | static |
| `feMergeNode` | 10 | 5 | defs/filter#outline |
| `feDropShadow` | 9 | 5 | defs/filter |
| `svg` | 8 | 8 | ルート（全ファイル `id="display" viewBox="0 0 1920 1080"`） |
| `defs` | 8 | 8 | ルート直下に1つ |
| `animateTransform` | 6 | 1 | doorAnim.svg の static 配下 |
| `feMorphology` / `feFlood` / `feComposite` / `feMerge` | 各5 | 5 | defs/filter#outline |
| `line` | 5 | 3 | static |
| `image` | 5 | 5 | ルート直下の参考画像（lcdParts なし→描画されない） |
| `feColorMatrix` | 4 | 4 | defs/filter#grayscale |
| `circle` | 4 | 4 | static |

`text`・`ellipse`・`polyline`・`use`・`radialGradient`・`clipPath`・`mask`・`pattern` はテンプレートに出てこない（funcCall のスケール処理は `ellipse`・`polyline`・`text`・`tspan`・`use`・`image`・`foreignObject` にも対応している: `Drawer.js:189-211`）。

### 2.2 lcdParts の値と要素の組み合わせ

| lcdParts | 件数 | 要素 | 直近の祖先 lcdParts（件数） |
|---|---|---|---|
| `textBox` | 143 | rect 143 | ルート23 / group 76 / arrange 44 |
| `static` | 104 | rect 55, polygon 23, path 13, g 7, line 3, circle 3 | ルート23 / group 81 |
| `group` | 61 | g 61 | ルート15 / group 28 / arrange 14 / slot 4 |
| `arrange` | 37 | g 37 | ルート15 / arrange 10 / group 12 |
| `arrangeArea` | 37 | rect 37 | arrange 37 |
| `groupArea` | 22 | rect 22 | group 22 |
| `generate` | 12 | g 12 | group 12（platform.svg のみ） |
| `funcArea` | 7 | rect 7 | funcDef の `<g>` 直下 7 |
| `numbering` | 7 | rect 7 | arrange 5 / group 2 |
| `mulShadow` | 6 | rect 6 | ルート 6 |
| `slot` | 6 | g 6 | ルート 6 |
| `slotArea` | 6 | rect 6 | slot 6 |
| `text` | 1 | g 1 | ルート 1 |
| `textArea` | 1 | rect 1 | text 1 |
| `textLine` | 1 | rect 1 | text 1 |

lcdParts を持たない要素（defs の外）:

| 要素 | 置かれ方（直近の祖先 lcdParts） | 属性 |
|---|---|---|
| funcCall の `rect` | arrange 6 / group 4 / slot 4 | `lcd-funcCall`, `lcd-arg`, `argOrder`, `slotPoint`, `isDraw`, `filter`, `lcd-verAlign`, `x/y/width/height/fill` |
| funcDef の `g` | ルート直下 7 | `lcd-funcDef` のみ |
| `rect` 53, `g` 9, `polygon` 5, `line` 2, `circle` 1, `animate` 14, `animateTransform` 6 | すべて static の配下（static がそのままクローンして出力） | 標準属性のみ |
| `image` 5 | ルート直下 | `href`, `x/y/width/height`, `opacity`, `id`(1) |

### 2.3 lcdParts ごとの属性（実テンプレートでの出現数）

| lcdParts | 属性（件数） |
|---|---|
| textBox | lcdText 143, data-style 143, x/y/width/height/fill 143, visible 64, isDraw 55, lcd-animType 33, lcd-fitX 29, lcd-color 22, lang 22, lcd-noFilter 16, lcd-holAlign 13, id 13, lcd-minComRatio 9, lcd-fitY 6, axis 6, spacing 6, base 6, lcd-margin 4, lcd-fitDir 2, transform 2, lcd-arg 2, data-textHeightRatio 2, lcd-verAlign 1 |
| static | fill 90, x/y/width/height 55, isDraw 44, lcd-color 31, points 23, rx/ry 15, d 13, data-basePoint 10, style 9, id 9, stroke-width 7, shadowId 5, lcd-noFilter 4, noFilterZ 4, x1/y1/x2/y2 3, stroke 3, filter 3, cx/cy/r 3, visibility 1 |
| group | isDraw 25, lcd-color 10, lcd-arg 4, slotPoint 4, shadowId 3, argDirection 2, lcd-fitY 2, lcd-noFilter 2, id 2, filter 1, visibility 1 |
| arrange | arrange-interval 35, arrange-axis 20, lcd-holAlign 15, isDraw 10, lcd-fitX 10, visible 8, lcd-arg 6, shadowId 4, filter 4, visibility 4, arrange-alignDepth 3, arrangeDirection 2, arrange-lineAlign 2, lcd-animType 2 |
| slot | slotNum 6, isDraw 4, interval 4, slotStart 4, setPoint 4 |
| numbering | lcd-numKey 7, symbolText 7, numberText 7, lineColor 7, outlineWidth 6, isDraw 6, lcd-minComRatio 5, lcd-holAlign 4, x/y/width/height/fill 7 |
| text | lcdText, lcd-holAlign, lcd-verAlign, interval, breakType（各1） |
| textLine | x/y/width/height/fill, data-style（各1） |
| generate | genfunc 12, genfunc-params 12, isDraw 8 |
| mulShadow | shadowId 6, x/y/width/height 6, fill 6（`url(#innerGradient)` / `url(#outerGradient)`）, style 6（`mix-blend-mode: multiply;`） |
| arrangeArea / groupArea / slotArea / funcArea / textArea | x/y/width/height/fill のみ（groupArea は fill 20/22） |

### 2.4 全属性一覧（標準SVGと独自の区別）

#### 標準SVG属性（エンジンは基本的にそのまま出力に残す）

`x`, `y`, `width`, `height`, `rx`, `ry`, `cx`, `cy`, `r`, `x1`, `y1`, `x2`, `y2`, `d`, `points`, `fill`, `stroke`, `stroke-width`, `opacity`, `style`, `transform`, `filter`, `visibility`, `id`, `viewBox`, `href`, `offset`, `stop-color`, `gradientUnits`, `in`, `in2`, `result`, `operator`, `radius`, `flood-color`, `flood-opacity`, `dx`, `dy`, `stdDeviation`, `type`, `values`, `attributeName`, `dur`, `repeatCount`, `calcMode`, `keyTimes`

このうちエンジンが**意味を持たせて読む**もの:

| 属性 | 読む場所 | 意味 |
|---|---|---|
| `x`/`y`/`width`/`height` | 各 Obj、`Drawer.js:86-89,124-127`、`MulShadowUtil.js:200-203`、`TextDrawer.js:18-21` | 各 *Area の領域、funcArea/funcCall のスケール、mulShadow の範囲、テキスト領域 |
| `fill` | `MulShadowUtil.js:74,199` | mulShadow のグラデーション参照 / 乗算対象の図形色。funcCall rect の `fill` はコピーしない（`Drawer.js:117`） |
| `transform` | `LcdPartsObj.js:42`、`TextDrawer.js:27,62`、`Drawer.js:165-178` | 出力をラッパーで包む / テキストの変形 / funcCall 展開時の translate 焼き込み |
| `filter` | `GObj.js:9` | g 系部品の filter を内側 `<g>` に移し、`lcd-noFilter` の子を外に出す |
| `id` | `Drawer.js:309` | defs の子の重複除外（先に出た方を使う）。その他の id はコードから参照されない（2.6節） |
| `offset`/`stop-color`/`stop-opacity` | `MulShadowUtil.js:95-97` | mulShadow のグラデーション計算 |
| `d`/`points` | `Drawer.js:203,209` | funcCall 展開時のスケール |
| `lang` | `TextDrawer.js:23,58`、`TextBoxObj.js:70`、`TextBlockObj.js:34` | 文字高さの計測言語（SVG2 にも同名の属性があるが、ここではエンジン独自の意味） |

#### 独自属性と、読んでいるファイル

`src` 全体を `getAttribute('名前')`／`attr('名前')` で grep した結果。

| 属性 | 読んでいるファイル:行 |
|---|---|
| `lcdParts` | `Drawer.js:76,360,375,394,431`、`ArrangeObj.js:30,71,149,151,164,170`、`SlotObj.js:35,68,69,89,95,203,266,267,279,285`、`GroupObj.js:32`、`TextBlockObj.js:14`、`MulShadowUtil.js:197` |
| `isDraw` | `Drawer.js:388`、`ArrangeObj.js:65`、`SlotObj.js:197` |
| `visible` | `LcdPartsObj.js:15`、`StaticObj.js:106`（static 配下の子孫の visible） |
| `lcdText` | `TextBoxObj.js:18`、`TextBlockObj.js:41` |
| `data-style` | `TextBoxObj.js:23`、`TextBlockObj.js:28`、`TextDrawer.js:22,57` |
| `lcd-color` | `Drawer.js:403`、`ArrangeObj.js:102,165`、`SlotObj.js:90,229,280`、`StaticObj.js:23,89`、`TextBoxObj.js:29` |
| `lcd-arg` | `ArrangeObj.js:40,186`、`SlotObj.js:121,299` |
| `argOrder` | `ArrangeObj.js:202`、`SlotObj.js:134,314` |
| `arrange-axis` / `arrange-interval` / `arrange-alignDepth` / `arrange-lineAlign` | `ArrangeObj.js:13` / `14` / `19` / `21` |
| `arrangeDirection` | `GObj.js:11` |
| `lcd-holAlign` | `LcdPartsObj.js:30`、`TextBlockObj.js:49` |
| `lcd-verAlign` | `LcdPartsObj.js:16`、`TextBlockObj.js:54` |
| `lcd-fitX` / `lcd-fitY` / `lcd-fitDir` | `LcdPartsObj.js:35` / `36` / `46` |
| `lcd-margin` / `lcd-minComRatio` | `LcdPartsObj.js:32` / `33` |
| `lcd-noFilter` / `noFilterZ` | `LcdPartsObj.js:38` / `40` |
| `lcd-animType` | `LcdPartsObj.js:19` |
| `shadowId` | `Drawer.js:423,441,451,467,490`、`ArrangeObj.js:155,157`、`SlotObj.js:80,82,271,273`、`MulShadowUtil.js:198` |
| `slotNum` / `slotStart` / `setPoint` / `slotPoint` | `SlotObj.js:23` / `19` / `17` / `72` |
| `interval` | `SlotObj.js:21`、`TextBlockObj.js:46` |
| `axis` / `spacing` / `base` | `TextBoxObj.js:71-73`、`TextDrawer.js:24-26,59-61`、`SlotObj.js:15`（axis）、`TextBlockObj.js:35-36` |
| `breakType` | `TextBlockObj.js:57` |
| `lcd-numKey` / `symbolText` / `numberText` / `lineColor` / `outlineWidth` | `NumIconObj.js:15` / `16` / `17` / `18` / `19` |
| `lcd-funcDef` / `lcd-funcCall` | `Drawer.js:67` / `Drawer.js:119-120` |
| `genfunc` / `genfunc-params` | `GenerateObj.js:11` / `19` |

コードは読むがテンプレートで未使用の独自属性: `lcd-flex`（`LcdPartsObj.js:31`、`TextBoxObj.js:6`）、`lcd-kuruTop`・`lcd-kuruBottom`（`LcdPartsObj.js:20-21`）、`data-text-height-ratio`（`TextBoxObj.js:75`、`TextBlockObj.js:37`、`TextDrawer.js:28`）。

#### どこからも読まれていない属性（死んだ属性・表記ゆれ）

| 属性 | 出現 | 状況 |
|---|---|---|
| `argDirection` | `defaultLineSVG.svg:75`、`overLineSVG.svg:67`（group、値 `0`） | src に読み出しなし。似た名前の `arrangeDirection`（`GObj.js:11`）とは別物 |
| `data-basePoint` | `defaultLineSVG.svg` の static 10件（例 `:83,97,123`） | src に読み出しなし。旧 `DefaultLineDrawer.js` 用（`inputSvg.md` の `body-defaultLine-stationText` の説明） |
| `data-textHeightRatio` | textBox 2件 | **表記ゆれ**。コードが読むのは `data-text-height-ratio`（`TextBoxObj.js:75`）。この2件は効いていない |
| `keyTime` | `doorAnim.svg` の `animateTransform` 6件（例 `:55,72`） | エンジンは触らない（static でそのまま出力）。SVG の正しい名前は `keyTimes` なのでブラウザも無視する |
| `visibility` | arrange 4・group 1（`transfers.svg:23,28,36,44`、`headerSVG.svg:58`） | group/arrange は新しい `<g>` を作って出力し元の属性を写さない（`GroupObj.js:137-139` など）ため効かない。static の1件（`doorAnim.svg:85`）はクローンされるので効く |
| `style`（mulShadow 上） | 6件 | mulShadow 自体は出力しない（`Drawer.js:360`、`MulShadowUtil.js:192-205` は `fill`/座標だけ読む）ので無意味 |
| funcCall rect の `fill` | 14件 | 展開時にコピー対象外（`Drawer.js:117`）。編集時の目印 |
| 各 *Area の `fill` | 全件 | 領域として読まれるだけで出力されない（目印） |

### 2.5 `<defs>` の中身

すべてルート直下の `<defs>` 1つにまとめて書かれている。

| id | 種類 | 中身 | 置かれているファイル（tokyu） | 参照元（url(#...)） |
|---|---|---|---|---|
| `innerGradient` | linearGradient（x1=0,y1=0,x2=0,y2=1） | stop 5 | header, defaultLine, overLine, platform, trainTypeChange | mulShadow `inner`、static |
| `outerGradient` | linearGradient（縦） | stop 6 | 同上 | mulShadow `outer`、static、header |
| `outlineGradient` | linearGradient（縦） | stop 2 | header, defaultLine, overLine, platform | trainTypeChange, header |
| `outline` | filter | feMorphology(dilate, radius=2) → feFlood(black) → feComposite(in) → feMerge(OUTLINE, SourceGraphic) | header, defaultLine, overLine, platform, trainTypeChange | arrange の `filter`（defaultLine/overLine/trainTypeChange） |
| `dropShadow` | filter（x/y -50%, 200%） | feDropShadow(dy=4, std 4, black, 0.5) | header, defaultLine, overLine, platform | header |
| `dropShadow2` | filter | feDropShadow(dy=-4) | header, defaultLine, overLine, platform | platform.svg:103（`url(./defs.svg#dropShadow2)` の旧表記） |
| `lineShadowLeft` / `lineShadowRight` | linearGradient（横） | stop 2 | defaultLine, platform | defaultLine |
| `grayscale` | filter | feColorMatrix(type=matrix) | header, defaultLine, overLine, platform | funcCall rect の `filter`（defaultLine/overLine） |
| `bodyHeaderGradient` | linearGradient | stop 2 | doorAnim, infoMessage, transfers | 同ファイル |
| `backGradient`, `sideGradient`, `handrailGradient`, `doorGradient`, `rightArrowGradient`, `leftArrowGradient`, `upArrowGradient` | linearGradient | stop 2〜3 | doorAnim | doorAnim |
| `rectShadow` | filter | feDropShadow | infoMessage | infoMessage |
| `tokyuBackGradient` | linearGradient | stop 12 | header | header |

- 同じ id は全ファイルで中身が完全に同一（全 19 id で variant 1）。
- エンジンの扱い: header と現在の body の `<defs>` 直下の子を、id が先に出たもの優先で1つの `<defs>` にまとめて出力（`Drawer.js:301-317`）。header が先なので、同じ id があれば header 側が使われる。
- `url(./defs.svg#id)` は読み込み時に `url(#id)` に置換される（後方互換、`Drawer.js:289-298`）。
- mulShadow が参照するグラデーションは `defsEl.querySelector('#id')` で引かれ、`x1/y1/x2/y2` を mulShadow rect に対する比率（objectBoundingBox 扱い。`gradientUnits` は読まない）、`stop` の `offset`・`stop-color`・`stop-opacity` を読む（`MulShadowUtil.js:82-98`）。色は `#RRGGBB`・`#RGB`・`rgb()/rgba()` のみ対応（`MulShadowUtil.js:6-33`）。
- generate の `platform` は自前の `<defs>`（ランダム id のグラデーション）を出力の中に入れる（`createPlatform.js:63-71,370`）。

#### id がコードから特別に参照されているか（inputSvg.md との照合）

- `inputSvg.md`（プロジェクト直下）は旧描画（`HeaderDrawer.js`・`DefaultLineDrawer.js`・`PlatformDrawer.js`・`FooterDrawer.js`）が `getElementById` 等で参照する id の一覧。
- 今の Drawer の `src` で id を使うのは次だけ:
  - `Drawer.js:309` defs の重複除外（id の値の意味は問わない）
  - `MulShadowUtil.js:84` mulShadow の `fill="url(#id)"` から defs を引く
  - `NumIconDrawer.js:36-52,82`・`IconDrawer.js:54-65` **アイコンプリセットSVG**（`public/iconPresets/*.svg`）内の `symbolArea`・`numberArea`・`lineColor`・`outline`。テンプレートではない
  - `Animator.js:264-266` 自分で作る `<style id="lcd-animator-styles">`
- したがって、テンプレート内の defs 以外の id（`background`、`header`、`header-back`、`header-stationNameText`、`carText`、`trainTypeText` など。tokyu header に 15 種）は**どれもコードから参照されていない**。`inputSvg.md` の一覧は今の Drawer には当てはまらない。

### 2.6 関数定義（lcd-funcDef）の実例

エンジンの規則（`Drawer.js:63-158`）:
- `lcd-funcDef` は **`<svg>` 直下の子だけ**が対象（`Drawer.js:66-67`）。中の `lcdParts="funcArea"` の rect が基準領域、それ以外がコンテンツ。funcArea が無い funcDef は登録されないが、DOM からは除かれる（`Drawer.js:84-94`）。
- funcDef 同士の入れ子呼び出し可（全 funcDef を集めてから展開、`Drawer.js:100-108`）。
- 呼び出しは `lcd-funcCall="名前"` を持つ任意の要素（実例は全部 rect）。`x/y/width/height` と funcArea の比で非均等スケールし、コンテンツを複製して呼び出し元の位置に直接挿入（ラッパー無し）。呼び出し元の `lcd-funcCall`・`x`・`y`・`width`・`height`・`fill` **以外の属性**を、複製したトップレベル要素に上書きコピー（`Drawer.js:117,137-153`）。
- 展開はテンプレート読み込み時に1回（`Drawer.js:19-28`）。

実テンプレートでの置き方:

| ファイル | funcDef 名 | 位置 | funcArea | 中身のトップ | 呼び出し側 |
|---|---|---|---|---|---|
| defaultLineSVG.svg | `stationInfo` | ファイル末尾（`:236`）、`<!-- 関数定義 -->` の下 | `x=1594 y=359 w=200 h=634 fill="none"` | group（groupArea 付き）の中に funcCall `stationContent` を2つ（`isDraw="!$dispStation.isGray"` と `isDraw="$dispStation.isGray" filter="url(#grayscale)"`） | slot 内の rect: `lcd-funcCall="stationInfo" lcd-arg="dispStation:defaultLine.dispStationList" argOrder="1" slotPoint="auto"`（`:176,180`） |
| defaultLineSVG.svg | `stationContent` | 末尾（`:245`） | 同寸、`fill="none"` | group（groupArea）＞ arrange・textBox・numbering など（`$dispStation.*` を参照） | stationInfo 内から |
| overLineSVG.svg | `stationInfo` / `stationContent` | 末尾（`:214,223`） | `x=1707 y=359 w=64 h=580`（`fill` は none / `#99999950`） | 同様 | slot 内（`:154,158`） |
| transfers.svg | `transferBox` | 末尾（`:61`） | `x=85 y=480 w=1263 h=140 fill="#99999950"` | arrange（`lcd-fitX`）＞ funcCall `transferLineBox`、funcCall `transferStationBox`（`isDraw="$transfer.station.isDraw" lcd-verAlign="center"`） | arrange 内の rect: `lcd-arg="transfer:transfers.transferList[0]"`（`:25`）または `lcd-arg="transfer:$transfers"`（`:32,40,48`） |
| transfers.svg | `transferLineBox` / `transferStationBox` | 末尾（`:70,83`） | `85,480,620,140` / `798,498,550,102` | arrange ＞ textBox・numbering | transferBox 内から |

呼び出し側で使われた属性: `lcd-arg` 8、`argOrder` 4、`slotPoint` 4、`isDraw` 5、`filter` 2、`lcd-verAlign` 1。funcCall の親は slot 4 / group 4 / arrange 6。

### 2.7 アニメーション要素

- テンプレートの `<animate>`・`<animateTransform>` はすべて `lcdParts="static"` の配下で、static はクローンをそのまま出力するので SMIL として動く（`StaticObj.js:10`）。
  - defaultLineSVG.svg の現在地アイコン: `<animate attributeName="fill" values="red;blue" dur="2s" repeatCount="indefinite" calcMode="discrete">`（`:193,210`）
  - doorAnim.svg: `animateTransform`（type=translate/scale）と `animate`（opacity）を `dur="2s" repeatCount="indefinite"` で組み合わせ（`:51-75` ほか）
- 生成部品 `train` は強調号車の点滅に `<animate>`、入線に CSS `@keyframes` を使う（1.6節）。

### 2.8 tokyu と JR_central の差分

`diff` の結果、8ファイル中6ファイルはバイト単位で同一。違いは2ファイルだけ。

| ファイル | 差分 |
|---|---|
| body/defaultLineSVG.svg:310 | tokyu はコメントアウトした参考画像、JR_central は `<image id="tokyu-okuHome" href="../body/JRC_lcd.png" ... opacity="0.5">` |
| header/headerSVG.svg:89-91 | 「号車/号车/호차」の textBox の位置: tokyu `x=1822 y=80` → JR_central `x=1807 y=137` |
| header/headerSVG.svg:173 | 参考画像: tokyu `../../../imgs/tokyu-platform.png` opacity 0.2 → JR_central `../body/JRC_lcd.png` opacity 0.5 |

- JR_central の body には参考画像 `JRC_lcd.png`（約 880KB）もある。JR_central フォルダは git 未追跡（作業中）。
- 本番の `public/display.html:80` は `SUPPORTED_DISPLAY_TYPES = ['tokyu']` で、JR_central はまだ読み込まれない。
- `<image>` は lcdParts が無いため Drawer は描かない（`Drawer.js:513-515`）。下敷きの参考画像として置かれている。

### 2.9 テンプレートの誤記（コードとの照合で見つかったもの）

| 場所 | 内容 |
|---|---|
| `pageInput/*/body/doorAnim.svg:175` | `fill="url(#backGradient"`（閉じ括弧なし） |
| `pageInput/*/body/doorAnim.svg:174-175` 他 | `id="background"` が同一ファイルに2つ |
| `doorAnim.svg` の animateTransform | `keyTime`（正しくは `keyTimes`） |
| textBox 2件 | `data-textHeightRatio`（コードは `data-text-height-ratio`） |

---

## 3. 付随リソース

### 3.1 drawParams.json（デバッグ用サンプル、26KB）

トップレベル（`drawParams.json`）:

| キー | 型 | サンプル値 / 子キー |
|---|---|---|
| `page` | string | `"defaultLineSVG.svg"`（`Drawer.currentBodySVG` がこれで body を選ぶ: `Drawer.js:40-44`） |
| `langId` | number | 0 |
| `runState` | number | 1 |
| `isStopping` / `isTerminal` / `isDrawNextStation` / `isDrawTime` / `isDrawLineName` | boolean | |
| `whole` | object | trainType, trainTypeEng, trainTypeSubText, trainTypeSubTextEng, nowStation, nextStopName, viaText, destination, carNumber, direction |
| `defaultLine` | object | sections, rootSection, arrowSection, drawPos, stationFrameNum, dispStationList |
| `overLine` | object | stationFrameNum, drawPos, rootSection, arrowSection, sections, dispStationList |
| `platform` | object | transfers（二次元配列）, transferCountLineP, otherLineInd, slotNum, leftSlotInd, otherCarNum, otherLeftSlotInd |
| `transfers` | object | transferList |

本番では drawParams は `public/Controller/` が作る。platform.svg が参照する `platform.isFar`・`platform.isDrawOther`・`platform.train.*`・`platform.otherTrain.*`・`platform.otherLine` は `ProgressController._buildPlatformTrains` が返す（`public/Controller/src/obj/ProgressController.js:1071-1152`）:
- `train`: `cars, carLength, gap, highlightCarId, carLabels, labelWidth, baseX, baseMode, drawLine, lineColor`
- `otherTrain`: `cars, carLength, gap, baseX, wholeLength, baseMode`
- `otherLine`: `lineIcon, name, eng`

### 3.2 その他の JSON

| ファイル | 内容 | 使う場所 |
|---|---|---|
| `pageNameList.json` | `["defaultLineSVG.svg","overLineSVG.svg","transfers.svg","platform.svg","doorAnim.svg"]`（infoMessage・trainTypeChange は含まない） | `index.html:242,250`（デバッグ）。本番は設定の `dispConfig` から集める（`display.html` 内 `pageNameList`） |
| `numIconPresetKeys.json` | `["N_tokyu","N_tokyo_subway","N_JR_central"]` | `index.html:243,248`（デバッグ）。本番は設定から集める |
| `iconList.json`（542KB） | オブジェクト。キー25個（`shin, D, H, O, G, N, S, M, A, T, C, tr, sub, n, s, j, t, a, z, l, k, m, h, K, I`）、値は `data:image/png;base64,...` または `data:image/svg+xml;base64,...` の文字列 | TextDrawer の `:キー:` アイコン記法（`TextDrawer.js:279-290`。値がオブジェクトならプリセット型アイコン）。本番は `settings.iconDict` を使い iconList.json は使わない（display.html のコメント） |

### 3.3 フォント

- テンプレートの `fontFamily`（data-style）: `"BIZ UDGothic"` 142件、`"sans-serif"` 162件、`"ShinGoPr6N, BIZ UDGothic"` 12件。生成部品内: `BIZ UDGothic`、`sans-serif`（`generators.js:101,124-125`）。
- 読み込み方（`index.html:7-15`、`public/display.html:7-14`、`public/LcdSimulator/index.html:7-14` で同じ）:
  - Google Fonts: `BIZ UDGothic`（400, 700）と `M PLUS 1`（100〜900）
  - `@font-face "Overused Grotesk"` ← `/fonts/OverusedGrotesk-SemiBold.woff2`（`public/fonts/`。Drawer フォルダの外）
  - `ShinGoPr6N` はどこでも読み込んでいない（端末にあれば使われる）
- 文字幅・字高は canvas で測る（`TextDrawer.js:312-357`）ので、描画前にフォントの読み込み完了が必要。本番は `await document.fonts.ready` してから描く（`public/display.html:379`）。

### 3.4 エンジンを別プロジェクトへコピーする際に必要なファイル

**JS**（`public/display.html:37-60` の読み込み順。これが現役の正しい組み合わせ）:

1. `src/utility/Animator.js`
2. `src/utility/TextDrawer.js`
3. `src/utility/NumIconDrawer.js`
4. `src/utility/IconDrawer.js`
5. `src/utility/ExprParser.js`
6. `src/utility/MulShadowUtil.js`
7. `src/objects/LcdPartsObj.js`
8. `src/objects/GObj.js`
9. `src/objects/StaticObj.js`
10. `src/objects/GroupObj.js`
11. `src/objects/TextBoxObj.js`
12. `src/objects/TextBlockObj.js`
13. `src/objects/ArrangeObj.js`
14. `src/objects/SlotObj.js`
15. `src/objects/GenerateObj.js`
16. `src/generators/colorChanger.js`
17. `src/generators/createRail.js`
18. `src/generators/createPlatform.js`
19. `src/generators/createTrain.js`
20. `src/generators/TransferWidget.js`
21. `src/generators/generators.js`
22. `src/objects/NumIconObj.js`
23. `src/main/Drawer.js`

すべてグローバル宣言のクラス・関数（モジュールではない）。初期化時に `window.lcdAnimator = new LcdAnimator()` が必要（`index.html:237`。`LcdPartsObj.js:96,98` が参照）。`Drawer.load(drawParams, iconList, numIconPresets, iconPresets, headerSVG, bodySVGMap)`（`Drawer.js:13`）。

**データ**:
- `pageInput/<表示タイプ>/header/headerSVG.svg` と `pageInput/<表示タイプ>/body/*.svg`
- アイコンプリセット SVG: `public/iconPresets/N_*.svg`（numbering 用）、`I_*.svg`（IconDrawer 用）。ホストが `/iconPresets/{key}.svg` からフェッチして渡す（`display.html` の `loadIconPresets`）。**Drawer フォルダの外**
- デバッグ用: `drawParams.json`、`pageNameList.json`、`numIconPresetKeys.json`、`iconList.json`、`index.html`
- フォント: `public/fonts/OverusedGrotesk-SemiBold.woff2`（Drawer の外）＋ Google Fonts の link
- 参考画像（描画には不要）: `imgs/*`、`pageInput/JR_central/body/JRC_lcd.png`

---

## 4. 不明点・注意

### コードと文書の食い違い

| 項目 | 文書 | コード |
|---|---|---|
| platform の黄色い線 | `doc/lcdParts.md:145` 「上面・側面・黄色い線・影」 | `yellowWidth`・`yellowOffset`・`yellowDashLength`・`colors.yellow` は読まれるだけで描かれない（`createPlatform.js:8`「未描画」） |
| generate の移動 | `doc/lcdParts.md:122` 「拡大縮小・移動はしない」 | `transform` 属性があればラッパー `<g transform>` で包む（`GenerateObj.js:76`→`LcdPartsObj.js:74-80`） |
| drawParams の platform | `manuals/drawParamsSpec.md:140-154`（transfers と未使用の文字列キーのみ）、`drawParams.json` も同じ | platform.svg は `platform.isFar / isDrawOther / train / otherTrain / otherLine` を参照（`ProgressController.js:1123-1151` が生成）。仕様書・サンプルに未記載 |
| テンプレートの id | `inputSvg.md` に多数の id と参照元 | 今の Drawer はテンプレートの id を defs の重複除外と mulShadow のグラデーション参照にしか使わない（2.5節） |

### デバッグページ・他ホストの不整合

- `index.html:254` は `drawer.load(drawParams, iconList, numIconPresets, headerSVG, bodySVGMap)` と5引数で呼ぶが、`Drawer.load` は6引数（4番目が `iconPresets`、`Drawer.js:13`）。さらに `index.html` は `IconDrawer.js` を読み込んでいない（`index.html:108-130`）のに `Drawer.load` は `new IconDrawer(...)` を呼ぶ（`Drawer.js:34`）。コード上はこのままでは動かない組み合わせ（実行して確かめてはいない）。コピー時は `public/display.html` の組み合わせを手本にすること。
- `public/LcdSimulator/index.html:305-320` は `GenerateObj.js` と `src/generators/*` を読み込んでいない。`Drawer.js:508` の `new GenerateObj(...)` に到達すると ReferenceError になるコード（実行未確認）。
- `index.html:227,249` と `LcdSimulator/index.html:425,476` は表示タイプ `tokyu` 固定。

### 生成部品の注意

- `train` の `animate` / `animStartX` / `animInitialSpeed` は generators.js が常に `animate:false` にするので効かない（`generators.js:154,166,315`）。エディタで編集項目にする意味はない。
- `train` の `lineLabel` を使うときは `wholeLength` を一緒に渡さないと中央寄せの計算が `NaN` になる（`generators.js:272-275`。createTrain は計算しない）。
- `platform` の `colors` と `train` の `labelStyleNormal` は浅いマージなので一部だけ書くと残りの既定値が消える。`train` の `highlight` だけは1段マージされる（`generators.js:295`）。
- `TransferWidget.overallArea` は `this.posParams.x`・`this.iconOffset`（どちらも未定義）を使うので x/y は NaN になるが、呼び出し側は `width` だけ使う（`TransferWidget.js:84-85`、`generators.js:274`）。
- `combineByOKLCH` は `document.body` が必要（`colorChanger.js:6-8`）。DOM のない環境（Node 等）では `highlightMixColor` を使う train は作れない。
- genfunc-params 内の参照は drawParams のみ。funcDef の中に generate を置いても `$引数` は渡せない（1.3節）。
- 生成部品の `visible` は、ルート側では `Drawer._resolveValue`（ドット記法のみ、ブラケット非対応、`Drawer.js:526-541`）で評価される。`isDraw` は `makeResolveValue`（ブラケット対応）で評価される。同じ式でも書ける記法が違う。

### フォント

- `"ShinGoPr6N, BIZ UDGothic"` は `getTextWidth` で `'ShinGoPr6N, BIZ UDGothic'` と全体を1つのフォント名としてクォートする（`TextDrawer.js:322-325`）。canvas の font 指定として意図どおりのフォールバックになるかはコードからは確定できない（未検証）。

### 確認できなかったこと

- `iconList.json` の各キーが実際にどの描画に使われているかは追っていない（構造のみ）。
- テンプレートの `isDraw`/`visible` の式の文法（ExprParser）はこの調査の範囲外。
