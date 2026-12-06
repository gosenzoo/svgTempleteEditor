# 詳細設計 02c: エディタ画面の本体（段階2c）

上位設計 `spec.md` §4・§5・§6.1・§6.2（編集 / プレビュー / 重ねの表示と拡大縮小・移動まで）・§6.3・§9・§10 の詳細。
使う部品: `src/schema/`（02a）、`src/model/`（02b）、`src/engineAdapter/`（01）。

---

## 1. 範囲

| 作ったもの | 内容 |
|---|---|
| 状態管理 `src/editor/` | 開いている文書、選択（複数）、ツリーの開閉、表示・非表示とロック（エディタ上だけ）、キャンバスの表示方式とタブ、変数リスト・アイコン辞書・重ねるSVG、確認の結果と入力欄の補助の受け口、自動の一時保存 |
| メニュー | 新規 / 開く / サンプルから開く / 保存（上書き）/ 名前を付けて保存 / 変数リスト / アイコン辞書 / 重ねるSVG / ヘッダー・ボディ / 取り消し・やり直し。未保存の印 |
| 要素ツリー | 種類のアイコン・名前・条件の印・警告の印、選択（Ctrl / Shift）、追加・削除・複製・上下・ドラッグ&ドロップ、表示・非表示、ロック |
| キャンバス | 編集表示（テンプレートをそのまま表示・クリックで選択・選択枠）、プレビュー、重ね、ホイールで拡大縮小、ドラッグで表示位置の移動 |
| 入力欄 | 定義表の全属性を分類ごとに。型ごとの入力、JSON 属性（キーごと / JSON）、その他の属性、固定画像、頂点の一覧、グラデーション、ソース編集 |
| 下の欄 | お知らせと警告の一覧（受け口だけ。中身は段階4） |

範囲外（次の段階）: キャンバスでのドラッグ操作（移動・拡大縮小・頂点）、確認（`src/validate/`）の接続、変数の候補とその場の評価、関数のタブ。

置き場所の規則の一本化（02a §9 の勧め）: `src/model/kinds.ts` の `ElementKind` は `src/schema` の `KindId` の別名、`ELEMENT_KINDS`・`LCD_PARTS_TO_KIND` は schema の再エクスポート、`canPlace` は `getPlacement` に委ねる薄い関数にした（model → schema の依存のみ。schema は model に依存しない）。食い違っていた3点（arrange・slot の中の mulShadow、slot 直下の static・image、子を読まない種類の中の inner）は schema の判定にそろう（試験あり）。

## 2. ファイル

```
src/editor/                 画面の状態とロジック（React 依存は react.tsx だけ）
├─ store.ts                 EditorStore（状態・操作・一時保存の予約）
├─ react.tsx                EditorStoreProvider / useEditorStore / useEditorState / useDocTree
├─ viewport.ts              キャンバスの表示範囲と座標変換（純粋な関数）
├─ editDisplay.ts           編集表示の複製（data-eid 付き）とクリックした要素の解決
├─ treeView.ts              ツリーの並び・表示名・追加先・追加できる種類・ドラッグ&ドロップの判定
├─ attrValue.ts             入力欄の状態・真偽や空欄の書き方・その他の属性・色・縦横比
├─ jsonValue.ts             JSON 属性のキーごとの値の変換・入れ子の書き方
├─ vertexEdit.ts            頂点の一覧の数値編集（model の geometry を使う）
├─ issues.ts                確認の結果（EditorIssue）と入力欄の補助（FieldAssistProvider）の型
├─ tabs.ts                  キャンバスのタブ（CanvasTab。段階2cは本体だけ）
├─ autosave.ts              自動の一時保存（IndexedDB / メモリ）と保存の予約
├─ fileIO.ts                ファイルの読み書き（File System Access API / <input> / ダウンロード）、画像の読み込み
├─ index.ts                 入口（react.tsx 以外）
└─ *.test.ts                単体試験（§9）

src/components/
├─ EditorApp.tsx            next/dynamic（ssr: false）で Editor を読む（文書モデルは DOMParser を使うため）
├─ Editor.tsx               ストアを作り、起動時の処理・キー操作・各領域の配置
├─ EditorShell.tsx          骨組み（段階1のまま）
├─ MenuBar.tsx              メニュー
├─ ElementTree.tsx          要素ツリー
├─ CanvasArea.tsx           タブ・表示方式・言語・デバッグ枠・プレビューの状態、キャンバス
├─ canvas/CanvasView.tsx    キャンバスの枠（拡大縮小・移動・層・座標変換の Context）
├─ canvas/EditLayer.tsx     編集表示の層
├─ canvas/SelectionLayer.tsx 選択枠の層
├─ PreviewCanvas.tsx        プレビューの表示先（段階1のまま）
├─ usePreview.ts            プレビューの描き直し（待ち時間つき）
├─ IssueList.tsx            下の欄（お知らせ・警告の一覧）
├─ params/ParamPanel.tsx    入力欄の全体
├─ params/AttrField.tsx     属性1つの欄
├─ params/inputs.tsx        確定で書く入力欄・色の欄・欄の下のメッセージ
├─ params/JsonAttrEditor.tsx data-style / genfunc-params
├─ params/OtherAttrs.tsx    その他の属性
├─ params/ImageSection.tsx  固定画像
├─ params/VertexEditor.tsx  頂点の一覧
├─ params/GradientEditor.tsx グラデーションの stop
├─ params/SourceEditor.tsx  ソース編集
└─ sampleCatalog.ts         サンプルの一覧（段階1のまま）
app/editor.css              エディタの部品のスタイル
```

段階1の仮画面 `PreviewWorkbench.tsx` は削除した（サンプルから開く・重ねるSVG・言語・デバッグ枠はメニューとキャンバスの上の欄へ移した）。

## 3. 状態（`src/editor/store.ts`）

`EditorStore` は React に依存しない外部ストア。`getState()` は変更のたびに新しいオブジェクトを返し、`subscribe()` で通知する（`useSyncExternalStore` でそのまま購読できる。依存パッケージの追加なし）。

```ts
interface EditorState {
    doc: SvgDocument; docVersion: number;          // doc.subscribe で受けた版
    fileName: string; fileHandle: FileHandleLike | null; dirty: boolean;
    selection: readonly string[]; anchorId: string | null;   // 最後が主の選択
    collapsed / hidden / locked: ReadonlySet<string>;        // エディタ上だけ（SVG に保存しない）
    canvasMode: "edit" | "preview" | "overlay"; activeTab: CanvasTab;
    templateRole: "header" | "body";
    drawParams / iconList: LoadedJson | null;      // { name, value, source: "sample" | "file" | "autosave" }
    overlay: { name, text } | null; langId: number; debug: boolean;
    issues: readonly EditorIssue[]; fieldAssist: FieldAssistProvider | null;
    focus: FocusRequest | null; notice: Notice | null;
}
```

- 文書の変更: `doc.subscribe` で版を写し、消えた要素を選択から外す。`dirty` は「開いた（保存した）時点の版と違う」か「一時保存から復元した時点で未保存だった」。取り消して元の版に戻っても未保存のまま（版は増え続けるため）。
- 開く: `open(text | SvgDocument, { fileName, fileHandle, templateRole, dirty })`。解析できなければお知らせを出して `false`、文書は変えない。開いた直後は、ルート以外の子を持つ要素を閉じる。
- 操作: `select` / `toggleSelect` / `selectRange` / `clearSelection` / `toggleCollapsed` / `setAllCollapsed` / `reveal` / `toggleHidden` / `toggleLocked` / `setCanvasMode` / `setActiveTab` / `setTemplateRole` / `setDrawParams` / `setIconList` / `setOverlay` / `setLangId` / `setDebug` / `setIssues` / `setFieldAssist` / `focusOn` / `notify` / `undo` / `redo` / `markSaved` / `newDocument`。
- 要素の操作（ツリー・メニューから）: `addKind(kind)`（ひな形）/ `addXml(xml, kind)`（固定画像など）/ `removeSelected` / `duplicateSelected` / `moveBy(id, ±1)` / `moveTo(dragId, targetId, "before" | "after" | "inside")`。どれも置き場所を `getPlacement` で確かめ、`no` は実行しない、`warn` は実行して警告のお知らせを出す。
- 入力欄からの属性の変更は、部品が `doc.setAttribute` などを直接呼ぶ（取り消しは doc の履歴。ストアは変更の通知で画面を更新する）。

### 3.1 自動の一時保存（`autosave.ts`）

- IndexedDB（DB `svgTempleteEditor`、ストア `autosave`、キー `current`）。大きな埋め込み画像を考えて localStorage は使わない。使えない環境ではメモリ上の保存先。
- 中身 `AutosaveRecord`: `format: 1`、`text`（serialize の結果）、`fileName`、`templateRole`、`dirty`、`savedAt`、利用者が読み込んだ変数リスト・アイコン辞書（サンプルは保存しない）、重ねるSVG。
- `store.startAutosave(backend, 800ms)`: 文書の版・ファイル名・資源のどれかが変わったときだけ予約し、最後の変更から 800ms 後に保存。選択などエディタ上だけの変化では保存しない。ページを離れるとき（`pagehide`）に予約分を書き出す。
- 起動時に復元（`store.restore(record)`）。履歴と ID は復元されない（02b §10）。URL の `?sample=…` か `?fresh=1` があれば復元しない。

### 3.2 ファイル（`fileIO.ts`）

- 開く: `showOpenFilePicker` があればそれで開き、ハンドルを持つ（上書き保存に使う）。無ければ `<input type="file">`。URL に `?fsapi=0` で常に `<input>`（自動の確認作業用）。
- 保存: ハンドルがあれば `createWritable` で上書き。無ければ `showSaveFilePicker`、それも無ければダウンロード。「名前を付けて保存」は常に保存先を選ぶ。Ctrl+S（Shift で名前を付けて）。
- 画像: 常に `<input type="file">` → `FileReader` でデータ URL → `Image` で元の大きさ → `createStaticImageXml`。
- 新規・開く・サンプルから開くの前に、未保存なら確認する。ファイル名に `header` を含めばヘッダー用、それ以外はボディ用と推測する（メニューで変えられる）。

## 4. 画面の部品

### 4.1 要素ツリー（spec §6.1）

- `doc.getTree()` を版ごとに作り直し（`useDocTree`）、`flattenTree(tree, collapsed)` で1列にして描く。
- 行: 開閉 / 種類のアイコン（`KIND_ICONS`。文字の印を種類ごとに色分け）/ 名前（`treeLabel`。`suggestLabel` の結果。要素名だけになるときは種類の表示名）/ 条件の印（`D` = isDraw、`V` = visible、`A` = lcd-arg）/ 警告の印（`countIssuesByElement(issues)` の件数）/ 表示・非表示とロックのボタン。直前のコメントは行のヒント。
- 選択: クリックで1つ、Ctrl で足す・外す、Shift で表示中の並びの範囲（`rangeSelect`）。Delete で削除、Esc で選択の解除（入力欄の中では効かない）。
- 追加（＋追加）: `resolveAddTarget` で追加先を決め（選択中の要素が子を持てる種類ならその末尾、そうでなければその直後、未選択ならルートの末尾）、`addableKinds`（= `getAllowedChildKinds(親の種類, { insideContainer })`）の種類だけを出す。ひな形は `KindInfo.template`。固定画像はファイルを選ぶ。追加した要素を選ぶ。
- 並べ替え: 上下ボタン（`moveBy`。同じ親の中で1つ前・後ろ = 重なり順）と、HTML の Drag and Drop。行の上 1/4 は前、下 1/4 は後ろ、真ん中は中（子を持てる要素のとき）。`checkDrop` で判定し、置けない場所（no・自分の中・ルートの前後）は落とせない（赤）、描かれない場所（warn）は橙で示して移動後に警告。lcdParts の無い要素は移動先で underlay / inner / defsItem に変わるものとして判定する。

### 4.2 キャンバス（spec §6.2）

**層の構成**（`CanvasView`）:

```
canvas-viewport（枠。overflow: hidden。ホイール・ドラッグを受ける）
└─ canvas-stage（viewBox の大きさの div。transform: translate(panX, panY) scale(zoom)）
   ├─ 中身の層（children。下から）
   │   ├─ preview-layer   プレビュー（PreviewCanvas）           … 表示方式が preview / overlay
   │   └─ edit-layer      編集表示（EditLayer）                  … edit のときだけ（段階3で、重ね表示の当たり判定は範囲で行うように変えた。03 §6）
   └─ canvas-overlay      文書座標の <svg viewBox=…>（pointer-events: none）
       ├─ SelectionLayer  選択枠
       └─ HandlesLayer    操作ハンドル（段階3。03-canvas-ops.md）
canvas-toolbar（倍率の表示・拡大・縮小・全体・1:1）
```

- 編集表示: `buildEditDisplay(doc, { hidden, showFuncDefs })` が文書のルートを `cloneNode` し、各要素に `data-eid`（エディタ内の ID）を付ける。非表示の要素と、本体のタブでは関数定義を `display="none"` にする。`script` 要素と `on〜` 属性は除く。`url(./defs.svg#id)` は `url(#id)` に直す（エンジンも読み込み時に同じ置き換えをする）。文書の版が変わるたびに作り直して `importNode` で入れる（React の管理外の子）。
- クリックで選択: `resolvePickTarget(doc, event.target, locked)`。`data-eid` を持つ祖先から始め、内側の要素（inner。static の子孫など）は親へ、ロック中（祖先のロックを含む）は親へ上がる。ルートまで上がったら何も選ばない。Ctrl で足す・外す、Shift で足す。何もない所のクリック（ドラッグしなかった）で選択を解除。
- 選択枠: `doc.getBBox(id)`（ルートの座標系）を枠で描く。主の選択は濃い青、範囲が近似（text など）のときは破線。線の太さは画面で 1.5px になるよう倍率で割る。
- 拡大縮小: ホイール（`wheelFactor`、1目盛り約 1.2 倍）でポインターの位置を中心に（`zoomAt`）。倍率は 0.02〜64。開いたとき・別のファイルを開いたとき・viewBox が変わったときに全体表示（`fitView`）。
- 表示位置の移動: 何もない所からのドラッグ、中ボタンのドラッグ、Space を押しながらのドラッグ（`panBy`）。プレビューだけの表示ではどこからでもドラッグで移動。

**座標変換**（`viewport.ts`）: 文書座標 (x, y) はステージ座標 `((x − vb.x)·zoom + panX, (y − vb.y)·zoom + panY)` に描かれる。`stageToDoc` / `docToStage` / `screenToDoc(view, vb, frame, clientX, clientY)` / `docToScreen` / `screenLengthToDoc` / `docLengthToScreen`。

### 4.3 プレビュー（spec §3）

- `usePreview(state, active)`: 表示方式が preview / overlay のとき、文書の版・変数リスト・アイコン辞書・重ねるSVG・役割・デバッグ枠・ファイル名のどれかが変わると、300ms 待ってから `renderPreview({ templateSvgText: doc.serialize(), overlaySvgText, templateRole, bodyPageName, drawParams, iconList, debug, langId })` で描き直す。待っている間に次の変更が来たら前の描画は捨てる。
- ボディ枠のページ名（`drawParams.page`）は、編集中がボディならそのファイル名、ヘッダーなら重ねるSVGのファイル名。
- 言語の切り替えは描き直さず `changeLang`。描き直すときは今の言語番号を渡す。
- 初期化の後に新しいフォントが読み込まれたら（engineAdapter の `onFontsChanged`。01 §3.4）、同じ待ち時間で描き直す（`fontEpoch` を描き直しの条件に入れる）。最初のプレビューと編集後のプレビューで文字の大きさ・位置が変わらないようにするため。
- エラーはキャンバスの左上に表示し、上の欄に「プレビューのエラー」。編集は続けられる。
- 変数リスト・アイコン辞書は、起動時にサンプル（`public/samples/drawParams.json` / `iconList.json`）を既定として読み込む（メニューに「（サンプル）」と表示）。利用者が読み込んだら置き換え、「既定」で戻す。
- 確認作業用に `data-testid="preview-status"` の `data-state`（off / loading / ok / error）と `data-version`（描いた文書の版）。

### 4.4 入力欄（spec §6.3）

- 選択中の主の要素について、`getElementContext(doc, id)` で `{ kind, ctx: { tagName, parentKind, ancestorKinds } }` を求め、**必ず文脈つきで** `getAttrDefs(kind, ctx)` を引く。
- 欄の状態 `buildFieldState(def, read)`: 値（無ければ null）、実際に使われる値、初期値のままか（未記入か初期値と同じ）、必須（`{ whenAttr, equals }` は評価済み）、必須なのに無い、効かない、エディタ専用、管理（lcdParts などは表示だけ）。効かない属性は値があるときだけ出す。分類（CATEGORY_INFO の順）ごとにまとめる。
- 型ごとの入力: number / string / expr / idList / svg は1行（path・points は複数行）、text（multiline）は複数行、enum は選択肢（未設定は初期値を表示、選択肢にない値も残す）、color は色の選択＋文字（`#rrggbbaa`・`rgb()`・`rgba()` の書き方を保つ）、boolean はチェック、json は JsonAttrEditor。
- 書き方: 文字の欄は Enter・欄を離れたときに確定（Esc で戻す）。空にすると属性を削除。真偽は `booleanAttrValue`（初期値と同じ状態なら削除、初期値が true のもの（textBox の lcd-flex）を外したら `"false"`）。× ボタンで削除。`href` は `doc.setHref`（xlink:href があればそちら）。
- 欄の頭: 表示名・属性名・必須・効かない・エディタ専用・値の書式（6分類。ヒントに書ける / 書けないもの）、? で説明・注意・条件・初期値の補足・$引数の可否。
- **差し込み口**: `AttrField` の `issues`（`issuesForField(state.issues, id, name)`）と `assist`（`state.fieldAssist?.({ elementId, attr, def, value })` の `suggestions` を `<datalist>`、`evaluation` を欄の下に表示）。要素全体の指摘は入力欄の上に出す。
- JSON 属性（`JsonAttrEditor`）: 「キーごと」と「JSON」の切り替え。壊れた JSON は JSON の直接編集だけ。data-style は `getStyleKeyDefs()` ＋ 定義にないキー（任意の CSS）の追加・変更・削除。genfunc-params は `getGenfuncDef(genfunc)` の引数（genfunc が未設定・未知なら JSON の直接編集）。1キーの変更は `doc.setJsonKey`（他のキーの順序を保つ）。入れ子のオブジェクトは `updateNestedObject`: `merge: "replace"`（platform の colors、train の lineLabel など）は今の値 → 初期値の順で全キーを埋めてからまとめて書く。`oneLevel` はそのキーだけ。数値の欄にも `#{変数}` を書ける（文字列のまま渡す）。効かない引数は書かれているときだけ出す。JSON の直接編集の書き出しは `formatJsonAttr`（`{"k": v, …}`、空なら属性を削除）。
- その他の属性: `listOtherAttrs`（入力欄に出ない属性を `classifyAttr` で dead / standard / unknown に分類）。値の変更・削除・追加（属性名の検査あり）。`href` の欄があれば `xlink:href` は「その他」に出さない。
- 固定画像（`ImageSection`）: 元の大きさ、埋め込みの大きさ（`estimateDataUrlBytes`。1MB 以上で注意）、外部参照の注意、画像の差し替え（位置は保つ。縦横比を保つ設定なら幅を保って高さを新しい比率に）、元の大きさに戻す（`naturalSizeAttrs`）。縦横比を保つ（`data-keep-ratio`）は位置と大きさの欄のチェックで、オンのとき width / height の片方を変えると `keepRatioAttrs` でもう片方も書く（比率は元の大きさ、無ければ今の範囲）。
- 頂点の一覧（`VertexEditor`）: polygon / polyline は points の各頂点の x・y、後ろに足す（辺の中点。polyline の最後は少しずらす）、消す。path は正規化していなければ「頂点を編集できる形に直す」（`normalizedPathString` を1回書く）、正規化済みなら頂点ごとに種類（始点 / 直線 / 曲線 / 円弧）・x・y、後ろに足す（`addPathVertexAfter`: 次の区間を分割、部分パスの最後なら直線を足す）、消す、区間の種類の変更（`setSegmentType`）、部分パスごとの閉じる・開く。
- グラデーション（`GradientEditor`、linearGradient / radialGradient）: stop の位置・色・不透明度、追加・削除、stop を選ぶ。style の stop-color があれば注意。
- ソース編集（`SourceEditor`）: `doc.getSource` を表示し、「適用」（Ctrl+Enter）で `doc.replaceSource`。解析エラーは表示し文書は変えない。ルートは編集できない。
- 入力欄は選択した要素ごとに作り直す（`key={id}`）。外から値が変わったときは描画中に手元の文字を合わせる（古い値が1フレーム見えないように）。
- 警告の一覧から移動（`store.focusOn(id, attr)`）すると、その欄までスクロールして強調する。

### 4.5 メニューとキー操作

- メニュー: §1 の表のとおり。取り消し・やり直しのボタンのヒントに操作名（`history.undoLabel()`）。ファイル名の前の ● が未保存の印。
- キー: Ctrl+Z 取り消し、Ctrl+Y / Ctrl+Shift+Z やり直し、Delete 削除、Esc 選択の解除、Ctrl+S 保存（Shift で名前を付けて）。入力欄・選択肢の中では Ctrl+S 以外はブラウザ標準の動き（文字の取り消しなど）を優先する。

## 5. 起動と URL の指定

| 指定 | 内容 |
|---|---|
| `?sample=tokyu/body/platform.svg` | サンプルを開く（一時保存から復元しない） |
| `?fresh=1` | 一時保存から復元しない（新規の文書） |
| `?mode=preview` / `overlay` / `edit` | 表示方式 |
| `?fsapi=0` | File System Access API を使わず `<input type="file">` で開く |

確認作業用に `window.__svgte = { store }` を置く（`store.getState().doc.serialize()` などで状態を見られる）。

## 6. 次の段階が繋ぐ箇所

段階3〜6 で繋いだ。今の受け口は次のとおり（詳細は各設計書）。

### 6.1 キャンバスのドラッグ操作（段階3 で実装済み。03-canvas-ops.md）

| 受け口 | 今の使い方 |
|---|---|
| `useCanvas()`（`src/components/canvas/CanvasView.tsx`） | `{ view, viewBox, screenToDoc, docToScreen, screenLengthToDoc }`。`HandlesLayer` が effect で `apiRef` に入れ、`useCanvasInteractions` のドラッグが使う |
| `CanvasView` の `overlay` | `SelectionLayer` と `HandlesLayer`（8方向・line の端・頂点・中点の印） |
| `CanvasView` の `onPointerDownContent` | `useCanvasInteractions` が選択・移動のドラッグ・重ね表示の当たり判定と順送りを行う |
| ドラッグの書き方 | `GeometryDragSession`（開始時からの合計の変換、`doc.applyPatches` の mergeKey）。段階6 で Esc の中止（`cancel` = `doc.abandon`）を足した（06 §4.3） |
| キー操作 | `Editor.tsx` → `handleCanvasKey`（矢印キー・頂点の Delete・Esc） |

### 6.2 確認（段階4b で実装済み。04b-validate-ui.md）

| 受け口 | 今の使い方 |
|---|---|
| `store.setAnalysis(analysis, issues)` | `startValidation(store)`（`validation.ts`）が文書の版・変数リスト・試験値などが変わるたびに入れる |
| `store.setFieldAssist(provider)` | `createFieldAssistProvider`（その場の評価・入力途中の確認・変数の候補）。段階6 で確定直後（解析結果が古い間）も値を確かめた結果を欄に出す（06 §4.6） |
| `store.focusOn(elementId, attr?, { key, range })` | 警告の一覧から移動。段階5 で別のタブの要素ならタブも切り替える |
| `state.drawParams` / `state.iconList` | 変数リストのパネル（`VariablePanel.tsx`）。段階6 で配列の要素・キーの追加と削除（06 §4.7） |

### 6.3 関数のタブ（段階5 で実装済み。05-functions.md）

| 受け口 | 今の使い方 |
|---|---|
| `CanvasTab`・`listCanvasTabs(doc)`（`src/editor/tabs.ts`） | 本体 + 関数定義ごとのタブ（印つき）。`tabOfElement` / `isInTab` で要素の属するタブ、`tabViewBox` で表示範囲 |
| `store.setActiveTab(tab)` / `store.openFunction(name)` / `store.createFunction` / `renameFunction` / `deleteFunction` | タブの切り替え（そのタブに無い選択は外す）・関数の操作。`select` / `focusOn` は別のタブの要素ならタブを切り替える |
| `EditLayer` の `scopeDefId`・`collectPickCandidates` の `scopeDefId` | 関数のタブではその関数定義の中身だけを表示・当たり判定 |
| `buildFuncPreview`（`src/editor/funcPreview.ts`） | 関数のタブのプレビュー（`usePreview` が使う） |

## 7. 既知の制限

- ~~`dirty` は版の比較なので、取り消しで保存時の状態に戻っても未保存のまま。~~ → 段階6 で履歴の状態の番号で判定するようにし、保存時点に戻ると消える（06 §4.4）。
- 非表示（エディタ上だけ）は編集表示にだけ効き、プレビューには効かない（段階6 でこれを仕様として決め、プレビュー中はその旨を出す。06 §4.5）。
- 編集表示はテンプレートをそのまま表示するので、textBox の文字は出ない（段階3 で文字の飾りを足した）。存在しない相対パスの画像（サンプルの下絵）は読み込みに失敗する（404）。
- File System Access API のハンドルは一時保存に入れないので、再読み込み後の「保存」は保存先の選択（またはダウンロード）になる。
- ツリーは全行を描く（仮想化なし）。サンプル最大の数百行では問題ない。
- 色の選択は `#rrggbb` だけ（透明度は文字の欄で書く。元の値の透明度は保つ）。

## 8. 確認の方法

- 単体試験（`npm run test`）: §9。
- 画面: 開発サーバーを起動し、`playwright-core`（devDependency）でヘッドレスの Edge を操作して確かめた（サンプルを開く → ツリー → 選択と入力欄 → 属性の変更で serialize とプレビューが変わる → 取り消し・やり直し → 追加・削除・複製 → ソース編集とエラー → キャンバスのクリックで選択・ホイールで拡大 → 重ね → 一時保存からの復元 → 新規。JSON の欄・その他の属性・頂点・グラデーション・固定画像の追加と縦横比・ドラッグ&ドロップ・置けない場所・上下・非表示）。スクリプトはリポジトリに入れていない（受入試験の手順は `docs/acceptance.md` で別に定める）。

## 9. 試験（`src/editor/*.test.ts`）

| ファイル | 内容 |
|---|---|
| `viewport.test.ts` | viewBox の読み書き、ステージ・画面と文書の座標の逆変換、全体表示、拡大縮小の中心が動かない、倍率の範囲、ホイール |
| `attrValue.test.ts` | 要素の文脈（親・祖先）、文脈で効く・効かないが変わる、欄の状態（初期値・条件付きの必須・効かない属性の表示）、真偽の書き方（初期値 true）、空欄の削除、その他の属性の分類、属性名の検査、色の変換と書き方の保持、縦横比、大きさの表示 |
| `jsonValue.test.ts` | 型ごとの欄の文字 ⇔ JSON（数値・#{変数}・真偽・色の null・union・配列）、replace の入れ子は全キーを埋める、oneLevel、定義にないキー |
| `treeView.test.ts` | 1列の並びと開閉、表示名・条件の印、範囲選択、追加先と追加できる種類（arrange の中の group）、兄弟の位置、落とし方、ドロップの可否（funcDef・defs・自分の中・ルート・警告） |
| `store.test.ts` | 新規・開く・解析エラー、版と未保存の印・保存・取り消し、選択（Ctrl・範囲・削除で外れる）、開閉・非表示・ロックを保存しない、移動の指定、確認の結果と補助の受け口、追加（入れ物の中・置けない・警告）、複製・上下・ドラッグ&ドロップ、自動の一時保存（待ち時間・選択では保存しない・資源・復元） |
| `editDisplay.test.ts` | data-eid、文書を変えない、script と on〜 の除去、defs.svg の参照、非表示と関数定義、クリックした要素の解決（inner → 親、ロック） |
| `vertexEdit.test.ts` | path の正規化の判定・頂点の一覧と部分パス・移動・追加（分割と末尾）・削除・区間の種類・閉じる、polygon / polyline の頂点の編集 |
