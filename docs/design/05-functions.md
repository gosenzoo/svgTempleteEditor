# 詳細設計 05: 関数のキャンバス（タブ）と関数呼び出し（段階5）

上位設計 `spec.md` §6（タブ: 本体 | 関数A | 関数B | ＋）・§7（関数）・§4（関数呼び出し・関数定義）の詳細。
根拠は `docs/survey/A-drawer-core.md` §3（funcDef / funcArea / funcCall の展開、コピーされる属性、入れ子）と `public/engine/` の `Drawer.js`・`ArrangeObj.js`・`GroupObj.js`。
使う部品: `src/model/funcs.ts`（02b §6・§7）、`src/validate`（04a の funcIndex・func-cycle）、`FuncArgSamples`（04b §7）、段階3 のキャンバスの操作（03）。

---

## 1. 範囲

| 作ったもの | 内容 |
|---|---|
| タブ | 「本体」と関数定義ごとのタブ（文書順）。funcArea の左上が (0,0) でない・funcArea が無い・同名の後の定義がある関数は `!` の印。「＋」で新しい関数（名前・funcArea の大きさ） |
| 関数のタブのキャンバス | funcArea の範囲に余白を付けて表示。その関数定義の中身だけを表示・選択・ドラッグ・頂点の編集（本体と同じ部品）。funcArea の大きさの変更（右・下・右下のハンドル、入力欄） |
| 関数の操作の欄（`FuncTabBar`） | 名前の変更（呼び出し側も）・削除（残る呼び出しを知らせる）・funcArea の幅と高さ・左上の印と「左上へ移す」・呼び出しの数・引数と試験値（`FuncArgSamples`） |
| 要素ツリー | 本体のタブは関数定義を除いた本体、関数のタブはその関数定義を根にした中身。何も選ばずに追加すると関数の中へ入る |
| タブの自動の切り替え | 別のタブの要素を選んだ・`focusOn`（警告の一覧など）したら、そのタブへ切り替える。タブを切り替えると、そのタブに無い選択と頂点の編集は外す |
| 関数のタブのプレビュー | 関数だけを描く仮のSVGを組み立てて描く（§5）。試験値の無い引数はプレビュー欄に知らせる |
| 関数呼び出し | ツリーの追加で呼ぶ関数を選ぶ（関数が無ければ先に作るよう促す）。入力欄に「この関数を開く」・引数ごとの lcd-arg の欄・コピーされる属性の説明・倍率。編集表示では枠の中に中身を薄く表示（§6）。ダブルクリックで関数のタブを開く |
| 関数から関数を呼ぶ | 循環は既存の確認（`func-cycle`）で警告。薄い表示は深さ 4 で止まる |

範囲外: タブの並べ替え、関数の複製、関数のタブ同士の要素の移動（ツリーのドラッグ&ドロップはタブの中だけ）。

## 2. ファイル

```
src/editor/                       React に依存しない（単体試験の対象）
├─ tabs.ts（作り直し）            タブの一覧・要素の属するタブ（tabOfElement / isInTab / funcDefOf）・表示範囲（tabViewBox）・関数のタブの情報
├─ funcCanvas.ts（新規）          関数名の確かめと候補、呼び出しのひな形、倍率（funcCallScale）、lcd-arg の読み書き、引数の一覧（callArgRows）、コピーされる属性
├─ funcPreview.ts（新規）         関数のプレビューの仮のSVGと drawParams の組み立て（buildFuncPreview / funcPreviewNotice）
├─ editDisplay.ts（追加）         scopeDefId（関数のタブの表示）、呼び出しの枠と中身の薄い表示、生成部品の目印（06 §2）
├─ canvasOps.ts（追加）           collectPickCandidates の scopeDefId、関数定義は動かせない、allowedHandleDirs（funcArea は右・下・右下）
├─ treeView.ts（追加）            scopeTreeForTab、resolveAddTarget の既定の追加先
└─ store.ts（追加）               setActiveTab の選択の整理、select / focusOn のタブの切り替え、openFunction、createFunction / renameFunction / deleteFunction、
                                  addXml の既定の追加先（関数のタブ）
src/components/
├─ CanvasArea.tsx（変更）         関数のタブ・「＋」・FuncTabBar・プレビューの知らせ・表示範囲・ドラッグ中の表示範囲の固定・呼び出しのダブルクリック
├─ FuncTabBar.tsx（新規）         関数の操作の欄
├─ NewFuncForm.tsx（新規）        新しい関数の入力欄（タブの「＋」とツリーの追加で共通）
├─ ElementTree.tsx（変更）        タブに合わせたツリー、関数定義・関数呼び出しの追加
├─ usePreview.ts（変更）          関数のタブのプレビュー
├─ params/FuncCallSection.tsx（新規） 関数呼び出しの入力欄の追加部分
├─ params/ParamPanel.tsx（変更）  FuncCallSection を置く
└─ canvas/EditLayer.tsx・HandlesLayer.tsx・useCanvasInteractions.ts（変更） scopeDefId・ハンドルの向き・当たり判定の絞り込み
scripts/e2e/functions.mjs         画面の確認（§8）
```

## 3. タブ（`tabs.ts`）

- `CanvasTab = { kind: "main" } | { kind: "func", defId }`。`listCanvasTabs(doc)` は本体 + `listFuncDefs(doc)` の順。`CanvasTabInfo` に `offOrigin`（funcArea の左上 ≠ (0,0)）・`noArea`・`shadowed`。
- `isTabValid`: 関数のタブは「定義が svg 直下に残っていて lcd-funcDef がある」とき有効。消えたらストアが本体へ戻す（段階2c のまま）。
- 要素の属するタブ: `funcDefOf(doc, id)` = svg 直下の祖先（自身を含む）が lcd-funcDef の g ならその ID。`tabOfElement` は関数の中なら関数のタブ、ほかは本体。`isInTab` はルートと **svg 直下の defs の中**をどのタブにも属するものとする（グラデーションは関数からも参照し、入力欄の「stop を選ぶ」などでタブが飛ばないように）。
- 表示範囲 `tabViewBox(doc, tab, rootViewBox)`: 関数は `funcCanvasBox`（funcArea、無ければ中身の範囲）に、大きい方の辺の 8%（最小 10）の余白。大きさ 0 なら本体と同じ。
- **ストアの振る舞い**: `setActiveTab` はそのタブに属さない選択と頂点の編集を外す。`select(ids)` は主の選択が今のタブに属さなければ、その要素のタブへ切り替え、そのタブに属する選択だけを残す。`focusOn` も同じ（警告の一覧からの移動でタブが自動で切り替わる）。`addXml`（ツリーの追加）の追加先は、何も選んでいないとき関数のタブなら関数定義の末尾（`resolveAddTarget(doc, id, defaultParentId)`）。

### 3.1 関数の作成・名前の変更・削除（ストア）

| 操作 | 内容 |
|---|---|
| `createFunction(name, size)` | `validateFuncName`（空・空白・重複は不可）→ `addFuncDef`（svg 末尾、funcArea は (0,0)・`fill="none"`）→ そのタブを開く |
| `renameFunction(defId, name)` | `validateFuncName(…, defId)` → `renameFuncDef`（呼び出しの lcd-funcCall も1回の取り消しで戻る操作で書き換え）。書き換えた呼び出しの数を知らせる |
| `deleteFunction(defId)` | `deleteFuncDef`。呼び出しが残れば警告のお知らせ（描かれなくなる）。画面では削除の前に確認を出す（残る呼び出しの数つき） |
| `openFunction(name)` | `findFuncDef`（同名なら後の定義 = エンジンと同じ）のタブを開く。無ければ知らせる |

## 4. 関数のタブのキャンバス

- 表示: `EditLayer` に `scopeDefId` を渡す → `buildEditDisplay` は svg 直下のうち「その関数定義」と「defs」以外を `display="none"`。本体のタブでは従来どおり関数定義を出さない。
- 当たり判定: 編集表示は DOM の当たり（隠した要素は当たらない）。重ね表示は `collectPickCandidates(doc, { scopeDefId })` で、svg 直下はその関数定義の中だけを辿り、関数定義そのものは候補にしない（03 §10 の注意への対応）。
- 動かせる要素: **関数定義そのものは動かせない**（`immovableReason` = 「関数定義（中身や funcArea を選んで動かす）」。動かしても描画は変わらず funcArea が (0,0) から外れるだけのため）。中身・funcArea は従来どおり動かせる。
- funcArea の大きさ: funcArea 1つだけを選ぶと、ハンドルは右・下・右下だけ（`allowedHandleDirs`。左上を保つ）。ドラッグで動かすことはできる（その場合はタブと操作の欄に印が付き、「左上へ移す」で戻せる）。操作の欄の幅・高さでも変えられる。funcArea が無い関数は「funcArea を追加」。
- **ドラッグ中の表示範囲の固定**: 関数のタブの表示範囲は funcArea に合わせて変わるので、funcArea を広げると全体表示し直してポインターと文書の座標の対応がずれる。ドラッグ中（`dragInfo` がある間）は表示範囲を固定し、離したら新しい範囲で表示し直す（`CanvasArea`）。
- 座標はすべてルートの座標系のまま（funcDef に transform は無い前提。あれば `elementMatrix` が反映する）。`getBBox`・ハンドル・`GeometryDragSession` はそのまま使える。
- 左上へ移す: `moveFuncAreaToOrigin`（中身ごと平行移動。1回の取り消しで戻る）。**勝手には動かさない**（既存のテンプレートは印を出すだけ）。新しく作る関数は必ず svg 直下で左上 (0,0)。

## 5. 関数のタブのプレビュー（`funcPreview.ts`）

`buildFuncPreview(doc, defId, { drawParams, args, samples })` → `{ ok, svgText, drawParams, viewBox, args, missing, wrapped }` または `{ ok: false, message }`。

1. ルートを `cloneNode`。svg 直下は **defs・全部の関数定義・svg 直下の mulShadow** だけを残す（中から別の関数を呼ぶ・影やグラデーションを参照するため。本体の要素は消す）。
2. `viewBox` を関数のタブの表示範囲（§3）にする（エンジンの出力に viewBox は含まれず、アダプターはヘッダー枠に渡したSVGの viewBox を返すので、表示がキャンバスと一致する）。
3. 本体の代わりに `<rect lcd-funcCall="名前" x y width height>`（funcArea と同じ = 倍率 1、原寸）を置く。
4. **`$引数` の渡し方**: `lcd-arg` は arrange・slot（とその中の group）の子でしか読まれない（survey A §3.5）。試験値（`store.funcArgSamples[関数名]`）が1つ以上あり、その値が変数リストで見つかったら、

```xml
<g lcdParts="arrange">                                         <!-- arrangeArea = funcArea -->
  <rect lcdParts="arrangeArea" …funcArea…/>
  <g lcdParts="group" lcd-arg="引数1:__svgte.引数1">          <!-- groupArea = funcArea -->
    <rect lcdParts="groupArea" …funcArea…/>
    <g lcdParts="group" lcd-arg="引数2:__svgte.引数2"> …      <!-- 引数ごとに入れ子 -->
      <rect lcd-funcCall="名前" …funcArea…/>
```

   で包み、drawParams の**複製**に `__svgte: { 引数名: [試験値の実体] }`（値1つを要素1つの配列）を足す。
   - 位置と圧縮が変わらない理由: arrange の子は groupArea 付きの group 1つで、その大きさは arrangeArea と同じなので、整列（横・縦の揃え）でも圧縮でも位置・大きさは変わらない（`GroupObj.setSize` は倍率 1、`translate(x − areaX·1, …)` は 0）。関数の中身（展開後の一番上の要素）は group の子として `_buildContainerChildren` で作られるので、arrange の子のように整列されない（テンプレートの位置のまま）。
   - lcd-arg は1つの要素に1組だけなので、引数ごとに group を入れ子にする（子の args は親の args を `Object.assign` で引き継ぐ。`ArrangeObj.js` の `_buildContainerChildren`）。
   - arrange で包むと、中身の一番上の要素のうち arrange の中で作られない種類（text・generate）は描かれない（エンジンの arrange の中と同じ）。`$引数` を使う関数は実際にも arrange・slot の中で呼ばれるので、本番と同じ条件になる。
   - 試験値が1つも無い・値が見つからないときは包まない（`$引数` は未定義として描く）。
5. 引数ごとの状態（`ok` / `noSample` / `undefined`）を返し、`funcPreviewNotice` で「引数の値が無いので未定義として描いています: $a（試験値なし）、$b（x.y が変数リストに無い）」をプレビュー欄に出す。
6. 描けない場合: funcArea の無い関数（エンジンに登録されない）、同じ名前の定義が後にある関数（この定義は使われない）。

- 関数が必要とする引数は、確認の解析結果があれば `listFuncArgInfo(analysis)` の `args`（中で呼ぶ関数の分も含む `externalArgs`）、無ければ model の `funcArgs().external`。
- 関数のプレビューは重ねるSVGを使わず単独で描く（ヘッダー枠）。背景は白（関数の中身は背景を持たないことが多く、黒い文字が見えないため。`.func-preview`）。
- **エンジンで実際に描けることを確かめた**（§8）: transfers.svg の transferBox に `transfers.transferList[0][0]` を渡すと、路線記号のアイコン・路線名・英語名が本体と同じ配置で描かれる（`isDraw="$transfer.station.isDraw"` の駅の部分は値が無く描かれない = 本番と同じ）。defaultLineSVG.svg の stationInfo に `defaultLine.dispStationList[0]` を渡すと駅名・乗換が描かれる。

## 6. 関数呼び出し

### 6.1 追加

- ツリーの「＋追加」の「関数呼び出し…」で呼ぶ関数の一覧を出し、選ぶと `funcCallXml(doc, name)` = `<rect lcd-funcCall x="0" y="0" width height fill="#99999930">`（大きさは funcArea と同じ = 倍率 1）を追加先に入れる。関数が1つも無ければ新しい関数の入力欄を「先に関数を作ってください」と出す（作るとその関数のタブが開く）。
- 「関数定義」を追加しようとすると、新しい関数の入力欄を出す（ひな形の `func1` を直接入れない）。

### 6.2 入力欄（`FuncCallSection`）

| 部分 | 内容 |
|---|---|
| 呼ぶ関数 | 定義表の `lcd-funcCall` の欄（`ref: funcName` なので、06 §3 の参照の選択で関数名を選べる）。「この関数を開く」（ダブルクリックでも開く） |
| 倍率 | `funcCallScale`（呼び出しの width/height ÷ funcArea の width/height。0 以下は 1）。縦横で違えば注意 |
| 引数（$引数） | 関数が必要とする引数ごとに1行。`callArgRows(required, lcd-arg, outer)` で、この呼び出しの lcd-arg で渡す（`this`）・外側の lcd-arg で宣言されている（`outer`。`analysis.scopeOf(id).args` のうちこの呼び出しが宣言したもの以外）・どこからも渡らない（`missing`）を出す。行の欄に配列のパスを書くと `lcd-arg="引数名:パス"` を書く（1つの要素に1組だけなので、別の引数の指定は置き換えて知らせる）。変数の候補は lcd-arg の欄と同じ |
| lcd-arg が効かない位置 | 定義表の lcd-arg が `dead`（arrange・slot の子にならない位置）なら注意 |
| コピーされる属性 | 「x・y・width・height・fill・lcd-funcCall 以外の属性は、展開された中身の一番上の要素すべてにコピーされる（同名は上書き）。id は重複、transform は中身の transform を上書き」の説明と、今コピーされる属性の一覧（`copiedCallAttrs`）。関係する警告（04a の func-call-override など）はそのまま欄と一覧に出る |

### 6.3 編集表示の薄い表示（`editDisplay.ts`）

- `decorate` のとき、呼び出しの rect に色（`FUNC_CALL_COLOR`）の破線の枠と薄い塗りを付ける（`fill="none"` の呼び出しも中を押して選べるように。描画機構は呼び出しの rect を描かないので上書きしてよい）。
- 呼び出しの直後に `<g data-editor-ghost="深さ" pointer-events="none" opacity="0.5" transform="(呼び出しの transform) translate(tx,ty) scale(sx,sy)">` を入れ、中身（funcArea を除く関数定義の子）の複製を入れる。倍率はエンジンの展開と同じ式（`funcCallScale`）。表示だけなので座標は書き換えず transform で拡大縮小する（エンジンは座標属性を書き換えるが、見た目はほぼ同じ。文字の大きさなどの差は気にしない）。
- 中身の中の textBox には文字の飾り、呼び出しには同じ薄い表示を入れ子で足す。深さ `FUNC_GHOST_MAX_DEPTH = 4` で止める（循環した呼び出しでも止まる）。
- 薄い表示の中の要素には data-eid が無く pointer-events も無いので、選択・ドラッグの対象は呼び出しの枠だけ。呼び出しが非表示なら薄い表示も非表示。

## 7. 確かめた関係（関数から関数を呼ぶ・循環）

- 関数から関数を呼べる（ツリーの追加は関数のタブでも同じ）。循環は 04a の `func-cycle` が警告し、関数のタブでも警告の一覧から移動できる。
- 3段以上の入れ子で定義の順序によって展開されない場合は 04a の `func-nested-order` が警告する（エンジンの制限。survey A §3.4）。

## 8. 確認の方法

- 単体試験（`npm run test`）: §9。
- 画面: `scripts/e2e/functions.mjs`（開発サーバーを起動して `BASE=http://localhost:3126 node scripts/e2e/functions.mjs`）。
  1. transfers.svg: 関数のタブ3つと印、本体のタブのツリーに関数定義が出ない、呼び出しの中の薄い表示、呼び出しの入力欄の引数の欄（lcd-arg を書ける・入れ子の呼び出し）、関数のタブのツリー・編集表示
  2. 関数のタブの中身を押して選び lcdText を変える → 本体のプレビューに出る
  3. 関数のプレビュー: 試験値なしの知らせ → 試験値を入れると路線名が描かれ知らせが消える
  4. 左上へ移す（funcArea が (0,0)・印が消える）、名前の変更（重複は不可、呼び出し4つも変わる）、funcArea のハンドルは右・下・右下だけ、右のハンドルで広げる、ドラッグ中の Esc で戻る（06）
  5. 新しい関数（重複名は不可）→ ツリーで textBox を足すと関数の中へ → 本体で呼び出しを追加（funcArea と同じ大きさ）→ 本体のプレビューに描かれる、「この関数を開く」・ダブルクリック
  6. 保存した文字列で関数定義が svg 直下・funcArea の左上 (0,0)、開き直してもタブとプレビューが同じ
  7. defaultLineSVG.svg: stationInfo / stationContent のタブ、2段の薄い表示、stationInfo のプレビュー（試験値）
  8. 循環の警告と薄い表示が止まる、focusOn でタブが切り替わる、削除で本体に戻り残る呼び出しを知らせる、取り消しで戻る

## 9. 試験（`src/editor/functions.test.ts`）

| 対象 | 内容 |
|---|---|
| タブ | 一覧と印、要素の属するタブ（defs はどのタブにも属する）、表示範囲、関数のタブの情報 |
| 関数名と呼び出し | 名前の確かめと候補、呼び出しのひな形（funcArea と同じ大きさ・既定の大きさ）、倍率（0 なら 1）、lcd-arg の読み書き、引数の一覧（this / outer / missing）、コピーされる属性 |
| 編集表示・当たり判定・動かせる要素・ツリー | 関数のタブの表示、呼び出しの薄い表示（transform・当たり判定なし・入れ子）、循環で深さの上限、生成部品の目印、当たり判定の候補の絞り込み、関数定義は動かせない・funcArea のハンドル、タブのツリーと既定の追加先 |
| プレビューの組み立て | svg 直下の取捨と呼び出し・viewBox・元の文書を変えない、試験値で arrange と group の入れ子と `__svgte`（呼び出し側の値は変えない）、知らせ、描けない場合、サンプル（transfers.svg） |

ストアの試験（タブの切り替え・関数の操作）は `src/editor/finishing.test.ts`（06 §8）。

## 10. 既知の制限

- 薄い表示は transform で拡大縮小するので、文字の大きさ・線の太さはエンジンの展開（座標だけを書き換える）と少し違って見える。
- 関数のプレビューは試験値を「値1つ」として渡す。配列の各要素で複製される様子（本番の lcd-arg の複製）は本体のプレビューで確かめる。
- 関数のタブのプレビューは重ねるSVGを使わない（関数だけを描く）。
- タブの並べ替え・関数の複製は無い（ソース編集・ツリーの複製で代用）。
