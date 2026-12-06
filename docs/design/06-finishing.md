# 詳細設計 06: 段階6の残りとこれまでの未実装の仕上げ

上位設計 `spec.md` §4（扱う要素の全種類）・§6（画面）・§8.1（変数リスト）・§9（固定画像）の詳細。
これまでの設計（02c §7、03 §11、04b §8）の既知の制限のうち直せるものもここで直した。
根拠は `docs/survey/C-text-icon.md` §5（乗算影）、`D-generators-templates.md`（生成部品）、`A-drawer-core.md` §2.3（下絵）。

---

## 1. 範囲

| 作ったもの | 内容 |
|---|---|
| 追加のひな形 | defs の項目（線形・円形グラデーション、フィルター。id は重ならない名前）、乗算影（影のグラデーションも defs に足す）、下絵の画像（ファイルを選ぶ）、defs が無ければ作る |
| 参照の選択（`RefPicker`） | lcd-funcCall は関数名、shadowId は文書の中の乗算影の名前（カンマ区切りの複数指定）、mulShadow の fill と色の欄（fill・stroke）は文書の中のグラデーション（url(#id)）、lcd-numKey はプリセットのキー |
| 固定画像 ⇔ 下絵 | 入力欄の「下絵にする」「固定画像にする」（lcdParts="static" の付け外し。下絵は svg 直下だけ）。下絵の画像にも画像の欄（差し替え・元の大きさ） |
| 生成部品の目印 | 中身が空で見えない generate に、基準の位置（anchorX/Y・baseX/Y）の目印を編集表示に出す（押すと選べる） |
| 頂点の一覧の連動 | 入力欄の頂点の一覧とキャンバスの選択中の頂点（`state.vertexEdit.selected`）の連動、入力欄の「頂点を編集」 |
| ドラッグ中の Esc | 移動・拡大縮小・頂点のドラッグを中止し開始時の状態へ戻す（取り消しの履歴にも残さない） |
| 未保存の印 | 履歴の状態の番号で判定し、取り消しで保存時点に戻ると消える |
| 非表示とプレビュー | エディタ上の非表示はプレビューに**効かせない**と決め、プレビュー中はその旨を出す |
| 確認のメッセージ | 効かない属性の警告文の重複（「ここでは効かない。…効かない。」）、確定直後に古い確認のメッセージが残る件 |
| 変数リストのパネル | 配列の要素の追加（最後の要素の複製）・オブジェクトのキーの追加・要素とキーの削除 |
| 確認 | spec §4 の全種類について ①追加 ②入力欄 ③編集表示 ④プレビューを画面で確かめた（§7 の表）。新規の文書から画面の操作だけでヘッダー風のテンプレートを作り、保存 → 開き直し → プレビューまで通した |

## 2. 追加のひな形（`src/editor/addTemplates.ts`、ストア）

| 関数・操作 | 内容 |
|---|---|
| `uniqueId(doc, base)` | `base1, base2, …` のうち文書の id で使われていないもの |
| `defsItemXml(doc, kind)` | `linearGradient`（x1=0 y1=0 x2=0 y2=1、白 → 灰の stop 2つ）・`radialGradient`（cx=cy=r=0.5）・`filter`（feDropShadow 1つ。中身はソース編集で書く） |
| `store.addDefsItem(kind)` | 1つの取り消しの項目で「svg 直下の最初の defs（無ければ svg の先頭に作る）」に足して選ぶ。2つ目以降の defs を選んでいたら、最初の defs に足した旨を知らせる（エンジンは最初の defs だけを読む） |
| `mulShadowXml(doc)` / `store.addMulShadow()` | 影の名前 `shadowN`（mulShadow の shadowId で重ならない）とグラデーション `shadowGradientN` を作り、1つの取り消しの項目で defs にグラデーション、追加先に `<rect lcdParts="mulShadow" shadowId fill="url(#…)" style="mix-blend-mode: multiply;">` を入れる（survey C §5.1: 読まれるのは shadowId・fill・x・y・width・height。グラデーションは x1・y1・x2・y2 と stop だけ）。置けない場所なら何もしない |
| `underlayImageXml(img)` / `store.addUnderlayImage(img)` | lcdParts の無い `<image href="data:…" x=0 y=0 width height opacity="0.5" preserveAspectRatio="none" data-natural-width/height>` を svg 直下の末尾に（下絵は svg 直下だけ） |
| `imageRoleToggle(doc, id)` | 固定画像 → 下絵: svg 直下のときだけ lcdParts を外す。下絵 → 固定画像: lcdParts="static"（preserveAspectRatio が無ければ none も） |

ツリーの「＋追加」: defs の中では「定義の項目」の代わりに3つのひな形を出す。乗算影は `addMulShadow`、下絵はファイルを選ぶ（`pickImage`）。既存のテンプレートの下絵（相対パスの href）はそのまま保つ（書き換えない）。

## 3. 参照の選択（`src/editor/refOptions.ts`・`params/RefPicker.tsx`）

`refOptionsFor(doc, def, presetKeys)` が定義表の `ref` から選択肢を作り、`AttrField` の入力の下に `RefPicker` を出す（JSON の欄・管理の欄を除く）。

| 欄 | 選択肢 | 選び方 |
|---|---|---|
| `ref: funcName`（lcd-funcCall） | `listFuncNames`（関数定義の名前） | 選ぶと置き換え |
| `ref: shadowId`（idList の shadowId） | `listShadowNames`（文書の lcdParts="mulShadow" の shadowId） | 名前の札を押すたびにカンマ区切りの一覧に足す・外す（`toggleInIdList`。空なら属性を消す） |
| `ref: defsUrl`（mulShadow の fill）、色の fill・stroke（目印の色 = editorOnly は除く） | `listGradients`（id のある linearGradient / radialGradient）→ `url(#id)` | 選ぶと置き換え |
| `ref: numPreset`（lcd-numKey） | `getPresetKeys().numIconPresetKeys`（engineAdapter。読み込み前は「読み込み中」） | 選ぶと置き換え（`#{変数}` で書く場合は文字の欄に書く） |

選択肢が無いときは作り方の案内を出す（関数はタブの「＋」、乗算影はツリーの追加、グラデーションは defs を選んで追加）。

## 4. キャンバス・入力欄の仕上げ

### 4.1 生成部品の目印（`editDisplay.ts`）

`decorate` のとき、generate の複製の**子として** `<g data-editor-generate>`（「⚙ rail」などの札）を入れる。位置は `generateAnchor(el)` = genfunc ごとの基準のキー（rail・platform は anchorX/anchorY、train は baseX/baseY）の値（数値のときだけ）→ 定義表の初期値 → 0。子に入れるので、押すと generate が選ばれる（`resolvePickTarget` が data-eid の祖先へ上がる）。generate は今までどおりドラッグの対象外（spec §6.2）。

### 4.2 頂点の一覧の連動（`params/VertexEditor.tsx`）

- 見出しに「頂点を編集」（`panel-vertex-edit`）。押すとキャンバスの頂点の編集に入る・出る（ロック・非表示・読めない d は理由を知らせる。プレビューだけの表示なら編集表示に戻す）。
- キャンバスで選んだ頂点（`vertexEdit.selected.index`: path は区間の番号、polygon / polyline は点の番号）の行を強調する。行の番号を押すと、キャンバスでもその頂点を選ぶ（編集中でなければ編集に入る）。以後の矢印キー・Delete はその頂点に効く（段階3 の処理のまま）。

### 4.3 ドラッグ中の Esc（`pointerDrag.ts`・`geometryDrag.ts`・model）

- `beginPointerDrag` はドラッグ中だけ window の keydown を捕捉の段階で聞き、Esc で `onCancel` を呼んで終える（ほかの Esc の処理 = 選択の解除・頂点の編集の終わりには渡さない）。
- 戻し方: model に `History.abandon(mergeKey)` / `doc.abandon(mergeKey)` を足した。**まだ閉じていない直前の項目で鍵が一致するもの**を戻して捨てる（やり直しにも残らない）。ドラッグの鍵はドラッグごとに一意（`canvas-drag:n`・`vertex:n`）なので、そのドラッグの変更だけが消える。`GeometryDragSession.cancel()`、頂点のドラッグ（中点の印で足した頂点も含めて戻る）で使う。
- 選択はそのまま残る（Esc の中止で選択が外れない）。

### 4.4 未保存の印（model・ストア）

- `History` の項目に「状態の番号」を持たせ、項目を積む・まとめる（mergeKey）たびに新しい番号にする。`doc.stateId` = 取り消しの山のいちばん上の項目の番号（空なら 0）。
- ストアは保存した（開いた）ときの `stateId` を覚え、`dirty = 開いた時点で未保存 || doc.stateId !== 保存時の番号`。取り消しで保存時点に戻ると印が消え、やり直すとまた付く。一時保存から復元した文書（開いた時点で未保存）は保存するまで印が付いたまま。

### 4.5 非表示とプレビュー（判断）

エディタ上の非表示（spec §6.1。SVG に保存しない状態）はプレビューに**効かせない**。理由: プレビューは「保存したSVGをエンジンが描いた結果」を確かめるもので、エディタだけの状態で描画が変わると、保存した結果と見た目が食い違う。代わりに、非表示の要素があるときはプレビュー・重ね表示の上に「エディタ上の非表示（n 個）はプレビューには反映されません」を出す（`preview-hidden-note`）。描かれないことを確かめたいときは isDraw="false" を使う。

### 4.6 確認のメッセージ

- 効かない属性（attr-dead）の文: 定義表の説明が既に「効かない」「読まれない」と言っているときは、頭に「〇〇 はここでは効かない。」を付けず「〇〇: 説明」にする（`src/validate/attrChecks.ts`。例: visibility の文が「…効かない。…効かない。」と重なっていた）。
- 確定直後に古いメッセージが残る件: 文書全体の確認は待ち時間（250ms）の後に作り直すので、その間は前の結果が欄に残っていた。`ParamPanel` が「解析結果の版 ≠ 文書の版」（`stale`）を `AttrField` に渡し、その間は確定した値も補助で確かめた結果（`validateAttr`。04b §3.2 の1回だけの解析を使う）を欄に出す。確認が追いつくと文書全体の結果に戻る。

### 4.7 変数リストのパネル（`drawParamsEdit.ts`・`VariablePanel.tsx`）

| 関数 | 内容 |
|---|---|
| `removeAtPath(root, keys)` | 配列はその要素を詰め、オブジェクトはキーを消した新しい値（元の値は変えない） |
| `appendArrayItem(root, keys)` | 配列の末尾に最後の要素の複製（空なら null）を足す。配列でなければ null |
| `addObjectKey(root, keys, name, value = "")` | キーを足す（オブジェクトでない・空・重複は理由を返す） |

行にマウスを乗せると「＋要素」（配列）・「＋キー」（オブジェクト。名前は入力の窓で聞く）・「×」（消す）を出す。いちばん上にも「＋キー」。どれも一時的な書き換え（`store.editDrawParams`）で、「元に戻す」で戻り、一時保存には元の値を入れる（04b §6 のまま）。

## 5. ファイル

```
src/model/history.ts・document.ts（追加）   状態の番号（stateId）、abandon
src/editor/
├─ addTemplates.ts（新規）       §2
├─ refOptions.ts（新規）         §3
├─ store.ts（追加）              addDefsItem / addMulShadow / addUnderlayImage、未保存の印の判定
├─ geometryDrag.ts（追加）       cancel
├─ editDisplay.ts（追加）        生成部品の目印（generateAnchor）
├─ drawParamsEdit.ts（追加）     §4.7
└─ finishing.test.ts（新規）     §8
src/validate/attrChecks.ts（変更） attr-dead の文
src/components/
├─ ElementTree.tsx（変更）       defs の項目・乗算影・下絵の追加
├─ CanvasArea.tsx（変更）        非表示の注意
├─ VariablePanel.tsx（変更）     §4.7
├─ Editor.tsx（変更）            確認作業用の window.__svgte.debug（入力欄に出るはずの属性を数える）
├─ canvas/pointerDrag.ts・useCanvasInteractions.ts（変更） Esc の中止
└─ params/
   ├─ RefPicker.tsx（新規）      §3
   ├─ AttrField.tsx・useFieldAssist.tsx・ParamPanel.tsx（変更） RefPicker・確定直後の確認
   ├─ ImageSection.tsx（変更）   下絵の画像・固定画像 ⇔ 下絵
   └─ VertexEditor.tsx（変更）   §4.2
app/editor.css（追加）           関数のタブ・参照の選択・頂点の一覧の強調など
scripts/e2e/kinds.mjs            画面の確認（§7）
```

## 6. 確認の方法

`scripts/e2e/kinds.mjs`（開発サーバーを起動して `BASE=http://localhost:3126 node scripts/e2e/kinds.mjs`。ヘッドレスの Edge）。

- K: `?fresh=1` の新規の文書に、ツリーの「＋追加」だけで全種類を置く。①は「その種類を追加できた」と「置ける場所でだけ候補に出る」（svg 直下・defs・text・arrange・slot の中の候補）、②は「入力欄に、定義表から求めた全属性（効かない属性で値の無いものは除く決まり）の欄がすべて出る」（`window.__svgte.debug` で求めた属性名の集合と、`.field[data-attr]` の集合を比べる）、③は編集表示の要素の範囲が 0 でない・押して選べる（編集表示で押す → 選べなければ重ね表示で同じ所を押し直して順送り）・選んでドラッグすると範囲が動く（動いたら取り消す）、④はプレビューの出力に、その種類の印（色・文字・defs の id・画像・影のグラデーション・要素の数の差）があるか。
- R・V・M・H: §7 の後の箇条。

## 7. 確認の結果（種類 × ①〜④）

`node scripts/e2e/kinds.mjs` の結果（2026-11-25、全 165 項目 OK）。②の括弧は入力欄に出た属性の数。③は「見える / 選べる / ドラッグ」。「edit」は編集表示で押して選べた、「overlay」は重ね表示の順送りで選べた（入れ物は中の Area・子が前にあるため）。

| 種類 | ① 追加（置ける場所でだけ） | ② 入力欄 | ③ 編集表示 | ④ プレビュー |
|---|---|---|---|---|
| 図形（static） | ○（slot の直下は候補に出ない） | ○（31） | ○ / edit / 動く | ○（乗算影のグラデーションに置き換わった fill） |
| 固定画像 | ○（ファイルを選ぶ。範囲は (0,0)・元の大きさ） | ○（30） | ○ / edit / 動く | ○（data:image/svg+xml の image） |
| 文字枠（textBox） | ○ | ○（21） | ○ / edit / 動く | ○（「KTB金月洞」） |
| 複数行の文字（text） | ○（arrange・slot の中は候補に出ない） | ○（13） | ○ / overlay / 動く | ○（2行） |
| textArea | ○（text の中の候補は textArea・textLine だけ） | ○（7） | ○ / edit / 動く | ○ |
| textLine | ○ | ○（10） | ○ / edit / 動く | ○ |
| ナンバリング（numbering） | ○（プリセットを選択肢から選ぶ） | ○（18） | ○ / edit / 動く | ○（「TY 01」） |
| グループ（group） | ○ | ○（13） | ○ / overlay / 動く | ○ |
| groupArea | ○（ひな形に含む） | ○（7） | ○ / edit / 動く | ○ |
| 整列（arrange） | ○（中の候補に text・generate は出ない） | ○（19） | ○ / overlay / 動く | ○（lcd-arg で3つに複製） |
| arrangeArea | ○（ひな形に含む） | ○（7） | ○ / edit / 動く | ○ |
| スロット（slot） | ○（中の候補に static・image・text・generate は出ない。子に slotPoint） | ○（15） | ○ / overlay / 動く | ○ |
| slotArea | ○（ひな形に含む） | ○（7） | ○ / edit / 動く | ○ |
| 生成部品 rail | ○（genfunc を選ぶ） | ○（10） | ○（目印）/ edit（目印）/ 対象外 | ○ |
| 生成部品 platform | ○ | ○（10） | ○（目印）/ edit（目印）/ 対象外 | ○ |
| 生成部品 train | ○ | ○（10） | ○（目印）/ edit（目印）/ 対象外 | ○ |
| 関数定義（funcDef） | ○（新しい関数の入力欄。svg 直下だけ） | ○（2） | 関数のタブ / ツリー / 対象外（中身を動かす） | ○（関数の中身の色） |
| funcArea | ○（関数の作成に含む） | ○（7） | ○ / edit / 右・下・右下のハンドル | ○ |
| 関数呼び出し（funcCall） | ○（関数を選ぶ。無ければ先に作るよう促す） | ○（16） | ○ / edit / 動く | ○ |
| 乗算影（mulShadow） | ○（影のグラデーションも足す） | ○（9） | ○ / edit / 動く | ○（`_mulShadow_N` のグラデーション） |
| 定義（defs） | ○（svg 直下だけ） | ○（1） | 形なし / ツリー / 対象外 | ○ |
| defs: linearGradient | ○（defs の中の候補はグラデーション・フィルターだけ） | ○（9） | 形なし / ツリー / 対象外 | ○（出力の defs に入る） |
| defs: radialGradient | ○ | ○（10） | 形なし / ツリー / 対象外 | ○ |
| defs: filter | ○（中身はソース編集） | ○（6） | 形なし / ツリー / 対象外 | ○（出力の defs と filter の参照） |
| 下絵 | ○（画像ファイル。svg 直下） | ○（23） | ○ / edit / 動く | ○（描かれない） |

そのほか kinds.mjs で確かめたこと（すべて OK）:

- R: 固定画像の元の大きさ・埋め込みの大きさの表示、縦横比を保つ（幅を変えると高さも）、差し替え（幅を保って高さを新しい比率に、元の大きさも変わる）、元の大きさに戻す、固定画像 ⇔ 下絵、下絵の表示の切り替えと不透明度。色の欄でグラデーション、shadowId で影の名前、lcd-numKey でプリセットを選べる。フィルターのソースを編集できる。
- V: ソース編集で polygon に変え、入力欄の「頂点を編集」→ 行を押すとキャンバスの頂点が選ばれる、キャンバスで選んだ頂点の行が強調される、頂点のドラッグ中の Esc で戻る（頂点の編集は続く）、移動のドラッグ中の Esc で元の位置に戻る（選択は残る）。
- M: 保存で未保存の印が消え、変更で付き、取り消しで保存時点に戻ると消える。変数リストで配列の要素の追加・削除、キーの追加・削除、元に戻す。非表示の要素はプレビューに描かれ、その旨が出る。
- H: 「新規」→ 背景の rect・textBox・arrange（中に textBox と numbering）・関数1つとその呼び出し・固定画像を画面の操作だけで作り、「保存」（ダウンロード）→「新規」→「開く…」で開き直すと保存した文字列と同じ、プレビューに背景・関数の中身・文字・ナンバリング・画像が描かれる。

## 8. 試験（`src/editor/finishing.test.ts`）

| 対象 | 内容 |
|---|---|
| 未保存の印 | 取り消しで保存時点に戻ると消え、やり直しで付く。保存後の取り消し・やり直し。まとめた操作で別の状態 |
| ドラッグの中止 | 中止で開始時の値、取り消し・やり直しに残らない、閉じた項目・違う鍵は捨てない |
| タブと関数の操作（ストア） | 別のタブの要素の選択・focusOn でタブが切り替わり、切り替えでそのタブに無い選択が外れる、defs は切り替えない、関数のタブの既定の追加先、関数の作成（重複不可・タブが開く・(0,0)）・名前の変更（呼び出しも）・削除（残る呼び出し・本体に戻る）、openFunction |
| 追加 | defs が無いときに作って足す（1回の取り消しで戻る）、乗算影とグラデーション（1回で戻る）、下絵 |
| 参照の選択肢 | 関数名・影の名前・グラデーション・プリセット・目印の色には出さない、カンマ区切りの足し引き |
| ひな形 | 重ならない id・defs の項目・乗算影・下絵に lcdParts が無い、固定画像 ⇔ 下絵の可否 |
| 変数リスト | 要素・キーの削除（元の値は変えない）、配列の要素の追加（複製）、キーの追加（重複・オブジェクトでない） |

## 9. 既知の問題・未実装

- 生成部品の目印は基準の位置だけ（生成される形の範囲は分からないので、重ね表示の範囲の当たり判定・選択枠は無い）。位置が `#{変数}` のときは初期値の位置に出す。
- 参照の選択はグラデーション（url）だけで、フィルター・clipPath などの url(#id) は文字で書く。
- 乗算影のグラデーションは linearGradient のひな形だけ（radialGradient は影として読まれない）。
- 変数リストのキーの名前は入力の窓（prompt）で聞く。キーの名前の変更は無い（消して足す）。
- 非表示をプレビューに効かせる切り替えは用意しない（§4.5 の判断）。
