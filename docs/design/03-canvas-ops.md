# 詳細設計 03: キャンバスのドラッグ操作と重ね表示（段階3）

上位設計 `spec.md` §6.2（ドラッグ操作・種類ごとの対応・頂点の編集）・§4（下絵）・§9（固定画像の縦横比）の詳細。
使う部品: `src/model/`（02b の `planAffine` / `applyPatches` / `seal` / path・points の関数）、段階2c の `CanvasView`・`EditorStore`（02c）。

---

## 1. 範囲

| 作ったもの | 内容 |
|---|---|
| 選択と移動 | 編集表示・重ね表示で要素をドラッグして移動（複数選択はまとめて）。しきい値（3px）未満はクリック。矢印キーで1単位、Shift+矢印で10単位 |
| 拡大縮小 | 動かせる選択の合成の範囲に8方向のハンドル。Shift で縦横比を固定。circle と `data-keep-ratio="true"` の固定画像は常に固定。line は両端の点のハンドル。g 系は子孫をまとめて |
| 頂点の編集 | polygon / polyline / path。ダブルクリックかキャンバスの上の「頂点を編集」ボタンで入り、Esc か要素の外のクリックで抜ける。頂点・制御点のドラッグ、Delete で頂点の削除、辺の中点の印のクリック / ドラッグで追加 |
| 重ね表示 | プレビューの上に選択枠とハンドル。範囲（getBBox）での当たり判定、同じ場所の再クリックで下の要素へ順送り。移動・拡大縮小・頂点の編集もできる |
| 編集表示の見やすさ | textBox の枠の中に lcdText を小さく表示、各 Area を種類ごとの色の破線の枠、下絵の表示の切り替えと不透明度（どれもエディタ上だけ） |
| ドラッグ中の表示 | 座標・大きさの小さな数値。「整数に丸める」（既定オン） |
| 知らせ | generate が動かずに残った、transform などで近似した、動かせない（ロック中など）を下の欄のお知らせに出す |

範囲外: 入力欄（`src/components/params/`）の頂点の一覧と選択中の頂点の連動・入力欄からの「頂点の編集」ボタン（§8）、グリッドの表示、回転のハンドル、ドラッグ中の Esc での中止。

## 2. ファイル

```
src/editor/                       React に依存しない（単体試験の対象）
├─ canvasOps.ts                   ハンドルの位置・新しい範囲（比率・下限・丸め）・しきい値・矢印キー・動かせる要素・
│                                 縦横比を固定する要素・要素の座標系の行列・重ね表示の当たり判定と順送り
├─ geometryDrag.ts                GeometryDragSession（開始時からの合計の変換で書く移動・拡大縮小）、知らせの文
├─ vertexModel.ts                 頂点の編集のモデル（ハンドル・中点の印・移動・追加・削除・transform の変換）
├─ canvasKeys.ts                  handleCanvasKey（矢印キー・頂点の Delete・Esc）
├─ editDisplay.ts（追加）         buildEditDisplay の decorate / underlay
├─ brokenImage.ts（追加）         編集表示の読み込めない画像の枠・入力欄の読み込み確認（受入試験の不具合3）
└─ store.ts（追加）               vertexEdit / setVertexEdit

src/components/
├─ CanvasArea.tsx（変更）         操作の部品の接続、頂点の編集の状態の後始末、ダブルクリック、上の欄の設定（頂点を編集・整数に丸める・下絵）
├─ Editor.tsx（変更）             キー操作に handleCanvasKey を足した（入力中の判定の後、既存の処理の前）
└─ canvas/
   ├─ HandlesLayer.tsx            ハンドル・頂点・中点の印・ドラッグ中の数値の表示（overlay の中）
   ├─ useCanvasInteractions.ts    ポインター操作 → src/editor の関数 → doc の操作
   ├─ pointerDrag.ts              ドラッグの共通処理（しきい値・1フレーム1回・window で追う）
   └─ EditLayer.tsx（変更）       decorate / 下絵の表示を buildEditDisplay へ渡す
app/editor.css（追加）            .canvas-opts、キャンバスで文字を選択しない
scripts/e2e/canvas-ops.mjs        ヘッドレス Edge での操作確認（§9）
```

## 3. 状態

- `EditorState.vertexEdit: { elementId, selected: { index, role } | null } | null`（`store.setVertexEdit`）。`index` は path なら区間の番号（segIndex）、polygon / polyline / line なら点の番号。`role` は `end`（頂点）/ `c1` / `c2`（制御点。Q の制御点は c1）。SVG にも一時保存にも入れない。
- 後始末は `CanvasArea` の effect で行う（ストアの既存の処理は変えない）: 別の文書を開いた、要素が消えた、選択がその要素1つでなくなった、プレビューにした、のどれかで `null`。
- 「整数に丸める」・下絵の表示と不透明度は `CanvasArea` の部品の状態（エディタ上だけ。再読み込みで既定に戻る）。

## 4. 移動・拡大縮小

### 4.1 動かせる要素（`filterMovable` / `immovableReason`）

選択から次を除き、さらに他の対象の子孫を除く（親を動かせば一緒に動くため）。除いた理由は知らせに使う。

| 除くもの | 理由 |
|---|---|
| ルート、defs・defsItem・inner | 形を持たない・親の一部 |
| ロック中・非表示（祖先を含む） | spec §6.1。エディタ上だけの状態 |
| generate とその中 | spec §6.2「ドラッグの対象外」。選択と枠の表示はできる |
| ロック中の子孫を含む入れ物 | 動かすとロック中の要素も動いてしまう |

### 4.2 丸めを積み重ねない書き方（`GeometryDragSession`）

1. 開始時に `doc.xml` を丸ごと `cloneNode(true)` し、本物と複製の要素を同じ順に辿って対応表を作る（複製は変えない。祖先の transform も複製の中で辿れる）。
2. 動かすたびに、複製の要素に `geometry.planAffine(要素, S)` を当てて書き換え内容を求め、本物の要素へ写す。S はルート座標系の変換（移動 = 平行移動、拡大縮小 = `boxToBoxMatrix(開始時の範囲, 新しい範囲)`）。
3. 前回書き換えたのに今回の書き換えに無い属性（合計が 0 に戻った等）は、開始時（複製）の値に戻す。
4. `doc.applyPatches(label, patches, { mergeKey })` で書く。鍵はドラッグごとに一意（`canvas-drag:n`）なので取り消しの1項目にまとまり、離したら `end()`（= `doc.seal()`）。

02b §10 の「前回からの差分を translate に渡す」方式は小数3桁の丸めが積み重なるので使わない。履歴の項目には動かした回数分の Op が積まれる（取り消しは正しく1回で戻る）。動きは1フレームに1回へまとめるので、数百要素の group を数秒動かしても実用上問題ない量。

### 4.3 新しい範囲（`resizeBox`）

- 反対側の辺（角）は動かない。幅・高さは下限 `MIN_BOX_SIZE = 1` より小さくならない（裏返さない）。開始時に 0 の方向（水平な線など）は動かさない（そのハンドルも出さない）。
- 縦横比の固定: 角のハンドルは相対的に大きく動いた方の軸に合わせ、辺のハンドルはもう一方の軸を中心を保って合わせる。比率は `ratioLock` が決める: circle は常に固定、`data-keep-ratio="true"` の固定画像は常に固定で比率は元画像（`data-natural-width / height`。無ければ開始時の範囲）、ほかは Shift のときだけ（開始時の範囲の比率）。
- 整数に丸める: 動かした辺の座標を整数に。比率を固定したときの従う側の軸は比率を優先して丸めない。移動は開始時の範囲の左上が整数の位置に来るように丸める（`snapMoveDelta`）。頂点は点を丸める（`snapPoint`）。
- 複数選択は合成の範囲にハンドルを出し、全部に同じ S を当てる。

### 4.4 種類ごとの対応

| 種類 | 動き |
|---|---|
| rect / image / 各 Area | x・y・width・height（planAffine） |
| line（1本だけ選択） | 両端の点のハンドル（vertexModel の line）。本体のドラッグで全体の移動 |
| circle | 枠のハンドル、縦横比は常に固定（r が厳密に変わる） |
| ellipse | 枠のハンドル（cx・cy・rx・ry） |
| polygon / polyline / path | 枠のハンドル（座標の計算し直し）、頂点の編集 |
| g 系（group / arrange / slot / text / static の g / funcDef） | 子孫をまとめて。中の circle を縦横別の倍率で拡大すると近似（知らせる） |
| generate | 動かさない。group ごと動かすと残る（知らせる） |
| transform を持つ要素 | 平行移動は正確。属性で表せない変換は近似して知らせる（02b §5.3） |

知らせ（`geometryNotice`）: `skipped` のうち generate は「generate n 個は動かずに残りました」、それ以外は「n 個の要素は書き換えられませんでした（理由）」、`approximated` は「n 個の要素は近似で変換しました（理由）」。ドラッグを離したとき・矢印キーのときに1回だけ出す。

## 5. 選択とクリック（`useCanvasInteractions`）

`CanvasView` の `onPointerDownContent` で受け、true を返して表示位置の移動を止める。何も無い所（ルートまで上がった・当たりなし）は false（従来どおり表示位置の移動・選択の解除）。

| 押した所 | 動き |
|---|---|
| Ctrl / ⌘ | 選択に足す・外す（ドラッグしない） |
| Shift | 選択に足してドラッグ（まとめて移動） |
| 編集表示で、選択中の動かせる要素の範囲（`getBBox`、余裕は画面の 4px）の中（`selectionHitAt`） | 上に別の要素が重なっていても、選択のままドラッグ。動かさずに離したら、押した位置の要素（DOM の当たり）だけを選ぶ。何も無い所なら選択を外す |
| 選択中の要素、または選択中の要素の子孫（選択した group の中身） | 選択のままドラッグ。動かさずに離したら、押した要素だけを選ぶ（重ね表示では §6 の順送り） |
| それ以外 | その要素だけを選んでドラッグ |

- 編集表示の当たり判定は従来の `resolvePickTarget`（DOM の当たり。inner は親へ、ロック中は親へ）。ただし押した位置が選択中の動かせる要素の範囲の中なら、DOM の当たりより選択のドラッグを優先する（受入試験の不具合1。言語ごとに同じ場所へ重ねた textBox の下の方をツリーで選んでも、キャンバスでそのまま動かせる。重ね表示の「選択中の要素の上ならそのままドラッグ」と揃えた）。編集表示ではクリックで下の要素へ順送りはしない（クリックは押した位置の要素を選ぶ。下の要素はツリーで選ぶ）。
- 頂点の編集中の判定（要素の上なら頂点の選択を外す・外なら編集を終える）とハンドルの操作は、この判定より前に行われるので変わらない。
- 動かせる要素は**しきい値を超えた時点**の選択で決める（クリックで選び直した直後のドラッグも効く）。
- ドラッグは `beginPointerDrag`（`pointerDrag.ts`）: 押した位置からの画面上の移動が 3px 以上で開始、`requestAnimationFrame` で1フレーム1回、`window` で追う。座標は毎回 `screenToDoc` で変換する（ドラッグ中の拡大縮小にも追従）。
- ハンドル（`HandlesLayer`）は `pointer-events="all"` で、押したら `stopPropagation` して各操作を始める（`CanvasView` の処理は走らない）。
- `CanvasView` の座標変換（`useCanvas()`）は CanvasView の中でしか取れないので、`HandlesLayer` が effect で `apiRef` に入れ、`CanvasArea` 側のドラッグ処理が使う。

## 6. 重ね表示

- 層: プレビューの上に `SelectionLayer` と `HandlesLayer`（段階2c の「見えない編集表示を当たり判定に使う」はやめ、重ね表示では編集表示を描かない）。
- 当たり判定（`collectPickCandidates` + `pickAt`）: 文書の全要素の範囲（`doc.getBBox`）で判定する。候補から除く: ルート・defs・defsItem・inner・下絵・mulShadow、非表示・ロック中とその子孫、本体のタブでは関数定義とその中身、static / image の中身。余裕は画面の 4px（線など幅 0 の範囲も選べる）。
- 優先順: 面積の小さいもの → 同じ面積なら Area でない方（group と groupArea が同じ範囲のとき group を先に）→ 文書順で後（上に描かれる）のもの。
- 順送り（`cyclePick`）: 選択中の要素が候補にある所を、動かさずにクリックすると、候補の並びで今の主の選択の次（最後なら先頭）を選ぶ。例: group の中の rect → group → groupArea → rect。
- プレビューの描き直しは文書の版が変わるたびに 300ms 後（02c §4.3）なので、ドラッグ中のプレビューは少し遅れて追従する。枠とハンドルは即時に追従する。

## 7. 頂点の編集（`vertexModel.ts`）

### 7.1 モデル

`readVertexModel(el)` → `{ shape, matrix, inverse, segs, pts }`。

- `matrix` = 祖先と自身の transform（`elementMatrix` = `ancestorMatrix(el) × parseTransform(el.transform)`）。ハンドルは `matrix` で文書の座標へ写して表示し、書き込むときは `inverse` で要素の座標に戻す。読めない transform・特異な行列・読めない d（`parsePath` のエラー）は編集できない（知らせる。途中までしか読めない d を書き戻すと残りが消えるため）。
- path は `normalizePath` した区間（絶対の M / L / C / Q / A / Z）で扱う。**編集に入っただけでは d を書かない**。最初の編集で正規化後の d を書くので、正規化はその操作の取り消しの1項目に含まれ、1回の取り消しで元の d（相対・H/V のまま）に戻る。
- ドラッグ中は「開始時のモデル + 合計の移動量」で毎回 d / points を作り、`doc.setAttributes(id, attrs, { mergeKey: "vertex:n" })` で書く（離したら `doc.seal()`）。

### 7.2 ハンドルと操作

| 表示 | 内容 | 操作 |
|---|---|---|
| 頂点（白い四角。選択中は塗り） | path は M / L / C / Q / A の終点、polygon / polyline は各点 | クリックで選ぶ、ドラッグで移動。path の頂点を動かすと両側の3次曲線の制御点も一緒に動く（`movePathHandle`）。閉じた部分パスで始点と重なる最後の頂点も一緒に動く |
| 制御点（黄色い丸）と結ぶ線 | C の c1 は始点と、c2 は終点と、Q の制御点は両方と結ぶ（破線） | ドラッグで移動。円弧（A）は端点だけ（半径などは入力欄） |
| 辺の中点の印（桃色の丸） | polygon は最後の辺（最後 → 先頭）も。path は M 以外の区間の t = 0.5（曲線は曲線の上）。長さ 0 の閉じる線には出さない | クリックで頂点を足す、そのままドラッグで動かす（足すと動かすは取り消しの1項目）。直線・閉じる線は L を挿入、曲線・円弧は形を変えずに分割（`insertPathVertex`） |

- 頂点の削除（Delete）: 選んだ頂点を消す（要素は消さない）。polygon は3点、polyline と path は2頂点より減らさない（知らせる）。制御点は消さない（区間の種類は入力欄で直線に変えられる）。
- 頂点の編集中は枠の8方向のハンドルを出さない。要素の本体のクリックは頂点の選択を外すだけ（移動しない）。要素の外のクリックで編集を終える（その場所の要素の選択・移動は続けて行う）。
- 矢印キー: 頂点を選んでいればその頂点を文書の座標で 1 / 10 単位（transform がある要素は逆変換して書く）。1回の押下が取り消しの1項目。

## 8. 編集表示の見やすさ（`buildEditDisplay` の追加）

複製に対して、子を辿り終えた後に足す（足すと要素の対応がずれるため）。どれも SVG には保存しない。

- `decorate: true`:
  - textBox（rect）の直後に `<g data-editor-label pointer-events="none"><svg x y width height overflow="hidden"><text>lcdText</text></svg></g>` を入れる。文字の大きさは枠の高さの 0.45 倍（6〜22）、左寄せで縦の中央、青。transform・非表示は枠と同じにする。当たり判定は枠（rect）のまま。
  - 各 Area（`AREA_COLORS`: arrangeArea 橙・groupArea 緑・slotArea 紫・funcArea 青緑・textArea 桃）は `style` を上書きして薄い塗り＋色の破線の枠（描画機構は Area を描かないので、見た目の上書きで困らない。塗りを残すのは、従来どおり中をクリックして選べるようにするため）。
- `underlay: { visible, opacity }`: 下絵（種類 underlay）を `display="none"` にするか、`opacity` を付ける。
- 読み込めない画像（受入試験の不具合3。`src/editor/brokenImage.ts`）: `EditLayer` が複製をページに入れる前に `watchBrokenImages(svg, ページの URL)` で各 `<image>` の `error` / `load` を見張る。失敗したら画像を `opacity="0"`（要素は残すので当たり判定・選択はそのまま）にし、直後に `data-editor-broken-image`・`data-editor-label`・`pointer-events="none"` の `<g>`（範囲を示す薄い灰色の破線の枠と「画像を読み込めません」の小さな文字。transform・display は画像と同じ）を入れる。失敗した URL はページを開いている間覚え、作り直した複製では最初から枠にする（壊れた画像の印がちらつかない）。読み込めたら元に戻す。SVG には保存しない。入力欄の `ImageSection` は `probeImage` で同じ URL（相対パスはページの URL が基準）を試し、失敗なら「画像を読み込めません（相対パスはこのページの URL が基準になります）」を出す（`data-testid="image-load-failed"`）。

## 9. キー操作（`canvasKeys.ts`）

`Editor.tsx` のキー操作で、入力中の判定の後・既存の処理の前に `handleCanvasKey(store, e)` を呼び、true なら `preventDefault` して終わる。Ctrl / ⌘ / Alt 付きとプレビューだけの表示では処理しない。

| キー | 動き |
|---|---|
| 矢印 / Shift+矢印 | 頂点の編集中で頂点を選んでいればその頂点、そうでなければ動かせる選択を `doc.translate` で 1 / 10 単位（1回の押下が取り消しの1項目）。動かせない選択は理由を知らせる |
| Delete | 頂点の編集中で頂点を選んでいればその頂点を消す。そうでなければ従来どおり要素の削除 |
| Esc | 頂点の編集中なら編集を終える（選択は残す）。そうでなければ従来どおり選択の解除 |

## 10. 関数のタブ（段階5）が使うときの注意

- 当たり判定の候補は `collectPickCandidates(doc, { showFuncDefs })` で、今は「本体のタブなら関数定義を除く」だけ。関数のタブでは**その関数定義の中身だけ**を候補にする絞り込み（`scopeRootId` のような引数）を足すこと。
- `filterMovable` は関数定義（funcDef）そのものも動かせる要素として扱う。関数のタブで funcArea の左上を (0,0) に保ちたい場合は、funcArea・funcDef を動かせない要素にするか、移動後に知らせる判断を段階5で行う。
- 座標はすべてルートの座標系。関数のタブで `CanvasView` の viewBox を `funcCanvasBox` にしても、`doc.getBBox`・ハンドル・`GeometryDragSession` はそのまま使える（funcDef に transform が無い前提。あれば `elementMatrix` が反映する）。
- `HandlesLayer` / `useCanvasInteractions` は `CanvasArea` に依存しない形（store と apiRef を渡す）なので、関数のタブのキャンバスでも同じ部品を置けばよい。

## 11. 既知の制限

- ~~入力欄の頂点の一覧と `vertexEdit.selected` の連動、入力欄からの「頂点の編集」ボタンは未実装~~ → 段階6 で実装（06 §4.2）。
- ~~ドラッグ中の Esc での中止は無い~~ → 段階6 で実装（06 §4.3。開始時の状態へ戻し、取り消しの履歴にも残さない）。
- 関数のタブ（段階5）での使い方は 05 §4（当たり判定の絞り込み・関数定義は動かせない・funcArea のハンドル・ドラッグ中の表示範囲の固定）。
- 移動のスナップは整数への丸めだけ（グリッド・他の要素への吸着なし）。
- 回転した要素（祖先・自身の transform に回転を含む）の枠のハンドルは、ルート座標系の軸に沿った範囲で動く（四角などは近似になり知らせる）。頂点の編集は回転していても正確。
- 重ね表示の当たり判定は範囲（四角）なので、斜めの線や穴のある形の外側でも当たる。順送りで選び直せる。
- 頂点が重なった所（閉じた path の始点と最後の頂点など）は、上に描いた方のハンドルが押される。

## 12. 試験

| ファイル | 内容 |
|---|---|
| `brokenImage.test.ts` | 読み込めない画像の枠（画像は残して見えなくする・破線と文字・transform と display・2回入れない・外す）、error で枠にして同じ URL は次の複製で最初から枠・load で戻す（元の opacity も）、href の無い画像 |
| `canvasOps.test.ts` | 選択中の要素の範囲の当たり判定（上に重なった要素があっても当たる・余裕・複数選択・動かせない選択は当たらない）、ハンドルの位置、各ハンドルの新しい範囲（反対側が動かない）、下限と裏返らない、縦横比の固定（角・辺・中心を保つ・指定の比率）、整数への丸め、幅 0 の方向、しきい値・矢印キー・範囲の合成、動かせる要素（ロック・非表示・generate・ロック中の子孫・子孫の重複）、縦横比を固定する要素、要素の座標系の行列、当たり判定の優先順（小さい・Area でない・上）と除外、幅 0 の範囲の余裕、順送り |
| `geometryDrag.test.ts` | 小数の移動を繰り返しても最後の合計だけが効く、取り消し1回で全部戻る、合計 0 で元の値、group の子孫と generate の知らせ、seal の後は別の項目、拡大縮小、知らせの文 |
| `vertexModel.test.ts` | polygon / polyline のハンドルと中点、移動・追加・削除と下限、transform の変換と逆変換・矢印キー、line の端、path の正規化・制御点と結ぶ線・曲線の中点と分割・頂点の移動で制御点も動く・削除・長さ 0 の閉じる線・円弧、編集できない d / transform / 要素 |
| `canvasKeys.test.ts` | 矢印と Shift+矢印・取り消し、ロック・generate・修飾キー・プレビュー、頂点の矢印・Delete・Esc |
| `editDisplay.test.ts`（追加） | textBox の文字（transform・当たり判定なし・文書を変えない）、Area の破線、下絵の表示と不透明度 |

操作確認（`scripts/e2e/canvas-ops.mjs`。開発サーバーを起動してから `node scripts/e2e/canvas-ops.mjs`、`BASE` で URL を指定）: 試験用の文書を `store.open` で開き、マウスとキーで rect の移動としきい値・取り消し / やり直し、各ハンドル（右下・左上・上・行き過ぎ）と Shift、固定画像の比率、line の端と本体、group の移動と拡大縮小（子孫・近似の知らせ）、矢印キー、polygon の頂点の移動・追加（クリック・ドラッグ）・削除・取り消し、path の制御点・頂点・曲線の分割・削除・正規化を含む取り消し、ロック、重ね表示の選択・移動・拡大縮小・順送り・頂点、編集表示で重なった要素のうち選択中の方が動く（クリックは上の要素を選ぶ・ハンドル・範囲の外のクリック）、サンプル（textBox の文字・generate の知らせ・読み込めない下絵の枠と入力欄の注意・下絵の切り替え）、サンプル `tokyu/header/headerSVG.svg` の言語ごとに重なった textBox を中心からドラッグして選択中の方だけが動く、を確かめる。スクリーンショットは `E2E_OUT`（既定は OS の一時フォルダの `svgte-e2e`）。
