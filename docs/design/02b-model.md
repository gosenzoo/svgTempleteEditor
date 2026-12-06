# 詳細設計 02b: 文書モデル（段階2）

上位設計 `spec.md` §4・§6.1・§6.2・§7・§9・§10 の詳細。根拠は `docs/survey/A-drawer-core.md` §2・§3、`B-arrange-slot.md` §1.4。
コードは `src/model/`（React / Next.js に依存しない純粋な TS。DOM API は使う。ブラウザと jsdom の両方で動く）。依存パッケージの追加はない。

---

## 1. ファイル

| ファイル | 内容 |
|---|---|
| `kinds.ts` | 要素の種類 `ElementKind`（schema の `KindId` の別名）、置き場所の規則 `canPlace`（段階2c で schema の `getPlacement` に委ねる形にした。02c §1） |
| `classify.ts` | 種類の判定 `classify(el)` / `classifyWithParent(el, parentKind)` |
| `xml.ts` | 解析（DOMParser）、自前の直列化、XML 断片の解析、属性名と名前空間 |
| `history.ts` | DOM 変更の記録 `Op`、`Transaction`、取り消し・やり直しの `History` |
| `document.ts` | 文書モデル `SvgDocument`（ID、参照、コマンド、通知） |
| `tree.ts` | ツリーと要約 `buildTree` / `summarize` / `suggestLabel` |
| `jsonAttr.ts` | JSON 属性（`data-style` / `genfunc-params`）の読み書き |
| `funcs.ts` | 関数（lcd-funcDef / lcd-funcCall）の補助 |
| `staticImage.ts` | 固定画像の補助 |
| `geometry/` | `number`（数値の書き出し）、`matrix`（transform）、`points`、`arc`、`path`、`bbox`（範囲）、`transform`（移動・拡大縮小） |
| `index.ts` | 入口（幾何は `geometry` 名前空間で再公開） |
| `*.test.ts` | 単体試験（§9） |

## 2. データ構造

### 2.1 文書は「解析した XML の DOM」そのもの

- `SvgDocument` は `DOMParser.parseFromString(text, "image/svg+xml")` の結果の `Document` をそのまま持つ（`doc.xml`）。独自の木は作らない。
  - 未知の要素・属性・コメント・空白テキスト・CDATA・属性の順序は DOM にそのまま残る。
  - 編集は DOM を直接書き換える。編集していない部分は触れない。
- DOM に残らない情報は別に持つ:

| 項目 | 内容 |
|---|---|
| `prolog` | ルート要素より前の文字列（XML 宣言・DOCTYPE・コメント・空白）。そのまま書き出す |
| `epilog` | ルート要素より後の文字列 |
| `newline` | 元の改行（`\n` / `\r\n`）。XML の解析で CRLF は LF に揃うので、書き出しで戻す |
| 開始タグの原文 | 要素ごとの元の開始タグの文字列と、読み込み時の属性一覧（`WeakMap`）。§3.2 |

### 2.2 エディタ内の ID

- 各要素に `e1`, `e2`, … を振る（`WeakMap<Element, string>` と `Map<string, Element>`）。SVG には書き出さない。
- 読み込み時に全要素へ振る。挿入・複製・ソース置き換えで新しくできた要素にも振る（`register`）。
- 削除した要素も `Op` が持ち続けるので、取り消すと**同じ要素・同じ ID** が戻る。
- `getElement(id)` は文書の中にある要素だけを返す（削除済みなら `null`）。
- `replaceSource` は置き換え後の要素に元の ID を引き継ぐ（選択が外れない）。中の子孫は新しい ID。
- `duplicate` の複製（子孫も）は新しい ID。

### 2.3 種類（`kinds.ts`・`classify.ts`）

`ElementKind` = `root` `static` `image` `textBox` `text` `textArea` `textLine` `numbering` `group` `groupArea` `arrange` `arrangeArea` `slot` `slotArea` `generate` `funcCall` `funcDef` `funcArea` `mulShadow` `defs` `defsItem` `underlay` `inner`

判定の順（要素と祖先だけで決まる）:

1. ルート要素 → `root`
2. 親が `defs` → `defsItem`
3. 親が `static` / `image` / `defsItem` / `inner` / `underlay` / `mulShadow` → `inner`（親の一部）
4. 要素名が `defs` → `defs`
5. ルート直下の `<g lcd-funcDef>` → `funcDef`（ルート直下以外の lcd-funcDef は無視。`Drawer.js:66-95`）
6. `lcd-funcCall` 属性あり → `funcCall`（任意の要素・深さ。`Drawer.js:119-122`）
7. `lcdParts`: `static` は要素名が `image` なら `image`、ほかは表のとおり。未知の値は 8 と同じ扱い
8. 入れ子の `<svg>`（入れ物の中）→ `group`（エンジンは GroupObj として扱う。`Drawer.js:397`）
9. `lcdParts` なし: 親が「入れ物」（`root` `group` `arrange` `slot` `funcDef` `text`）なら `underlay`、それ以外（textBox の中の animate など）は `inner`

`canPlace(parent, child, insideContainer)` は `ok` / `warn`（置けるが描かれない）/ `no`（構造が壊れる）を返す（段階2c から判定は schema の `getPlacement` そのもの。下の根拠の説明は段階2b 時点のもの）。根拠は spec §4 の「置ける場所」と B §1.4（arrange / slot の直下で生成されるのは arrange・slot・textBox・numbering・static・group の6種。funcCall は展開後の中身次第なので許す）。

## 3. 読み込みと書き出し（`xml.ts`）

### 3.1 読み込み

- `parseSvgXml(text)`: DOMParser で解析。`parsererror` 要素（名前空間は問わない。Firefox / jsdom は文書全体、Chrome はルートの中）があれば `{ ok: false, message }`。ルートが SVG 名前空間の `svg` でなければエラー。
- 同時に `scanRoot(text)` で文字列を走査し（コメント・CDATA・PI・DOCTYPE の内部サブセット・属性値の引用符を考慮）、ルートの範囲（→ prolog / epilog）と、全要素の開始タグの原文を文書順に得る。

### 3.2 書き出し

- 自前の直列化 `serializeNode(node, opts)`。`XMLSerializer` は実装（ブラウザ / jsdom）ごとに引用符や名前空間宣言の出し方が違うので使わない。
- **開始タグの原文の再利用**: 属性一覧（順序・名前・値）が読み込み時と同じ要素は、元の開始タグの文字列をそのまま書く（属性の改行・引用符・`&gt;` などの書き方・`/>` の前の空白まで保つ）。子の有無が変わったときだけ閉じ方（`/>` ⇔ `></tag>`）を直す。属性を変えても、取り消して元の値に戻れば原文に戻る。
  - 原文と DOM の対応は「開始タグの数と要素名が一致する」ときだけ使う（DTD の実体などで崩れたら使わない）。
- 原文を使わない要素（新しく作った・属性を変えた要素）:
  - 属性は DOM の順序のまま修飾名（`xlink:href` など）で書く。値に `"` を含み `'` を含まなければ `'` で囲む（`data-style='{"a": "b"}'`）。
  - `&` `<` と引用符を実体参照に、改行・タブは `&#10;` `&#9;` にする（再解析で空白に正規化されないように）。`>` はそのまま。
  - 子のない要素は `<tag a="1" />`（属性なしは `<tag/>`）。
- テキストは `& < >` を実体参照、コメント・CDATA・PI はそのまま。
- 名前空間: DOM の属性として持っている宣言（`xmlns`, `xmlns:xlink` など）だけを書く。追加・置き換えの断片は、ルートの名前空間宣言を写した仮の `<svg>` で包んで解析するので、ルートで宣言済みの接頭辞（`xlink:` など）を使える。
- `serialize()` = `prolog` + ルートの直列化（改行を `newline` に）+ `epilog`。

### 3.3 断片の解析

`parseFragment(doc, xml)`: 仮の `<svg …ルートの xmlns…>` で包んで解析し、子ノードを `importNode` する。前後の空白テキストは捨てる（字下げは挿入側で付ける）。要素の外に文字があればエラー。

## 4. コマンドと履歴（`history.ts`・`document.ts`）

### 4.1 Op と Transaction

DOM の変更は3種類の `Op` として記録する。

| Op | 内容 | 取り消し |
|---|---|---|
| `attr` | 属性の設定・削除（前後の値） | 前の値に戻す。追加・削除では属性の位置が変わるので、前後の全属性の写し（`AttrSnapshot`）を持ち、写しで順序ごと戻す |
| `insert` | `parent.insertBefore(node, ref)` | 外す |
| `remove` | ノードを外す（元の `nextSibling` を覚える） | 元の位置へ戻す |

コマンドの関数は `Transaction`（`setAttr` / `insertBefore` / `remove`）を通してだけ DOM を書き換える。途中で例外が出たら `rollback()` で全部戻す。

### 4.2 実行と履歴

- `doc.execute(label, fn, { mergeKey })`: `Transaction` を作って `fn(tx)` を実行し、`Op` の列を1つの履歴項目にする。変更が無ければ履歴に積まない。実行中の入れ子の `execute` は外側にまとめる（→ `doc.transaction(label, fn)` で複数の操作を1項目にできる）。
- 公開の操作（§6）はすべて `execute` を通る。利用者の誤り（要素がない・XML を読めない等）は `ModelError` を投げて巻き戻し、`{ ok: false, message }` を返す。
- **連続するドラッグのまとめ**: `mergeKey` が直前の項目と同じで、その項目がまだ閉じていなければ、`Op` を直前の項目に追加する。`doc.seal()`（ドラッグの終了時）、別の操作、取り消しで閉じる。取り消すとドラッグ全体が一度に戻る。
- `undo()` / `redo()` / `canUndo()` / `canRedo()` / `history.undoLabel()` / `history.redoLabel()`。上限 500 項目（古いものから捨てる）。
- **通知**: `doc.subscribe(listener)` → `{ version, reason: "edit" | "undo" | "redo", label }`。`doc.version` は変更ごとに増える（React の `useSyncExternalStore` の版番号に使える）。

### 4.3 字下げ

要素の挿入・移動では、周りの空白テキストに合わせて改行＋字下げのテキストノードも一緒に入れる（保存したファイルが読みやすいように）。

- 兄弟の要素がある: 挿入位置の要素（末尾なら最後の要素）の直前の空白の最後の行を字下げとして使う。
- 子要素がない: 親の字下げ＋1段（1段の幅は、ルートの最初の子の字下げ。無ければ空白4つ）。
- 文字を含む要素の中（空白に意味がある可能性）は空白を足さない。
- 削除・移動元では、要素の直前の空白テキストも一緒に外す。
- これらの空白ノードも `Op` に記録されるので、取り消しで元の文字列に戻る。

## 5. 幾何（`geometry/`）

### 5.1 数値

`fmt(n)`: 小数3桁に丸め、末尾の 0 と `-0` を落とす（`1.5`、`3`、`0.333`）。移動・拡大縮小で値が数値として変わらない属性は書き換えない（元の書き方を保つ）。

### 5.2 範囲 `getBBox(el)` → `{ box, exact, reasons }`

- ルートの座標系（viewBox の単位）で返す。祖先と自身の `transform`（translate / scale / rotate / skewX / skewY / matrix）を行列にして反映する。回転していても厳密に計算する（四角は4隅、楕円は変換後の半幅、path は点を変換してから範囲）。
- rect / image / foreignObject / use / 入れ子 svg: x, y, width, height。line / circle / ellipse / polygon / polyline: 座標。path: §5.4 の範囲（3次・2次曲線の極値、円弧の極値まで）。
- g などの入れ物（group / arrange / slot / text / static の g / funcDef）: 子孫の合成。defs・グラデーション・フィルター・animate・title などは含めない。
- `exact: false` になるのは: `text` / `tspan`（文字の大きさはフォント次第なので位置だけ）、読めない transform、幅のない use。線の太さは含めない。

### 5.3 移動・拡大縮小

- `planTranslate(el, dx, dy)` / `planResize(el, fromBox, toBox)` → `GeometryPlan { patches, exact, skipped, approximated }`（DOM は変えない）。`translate` / `resize` は DOM に直接適用（履歴なし）。文書モデルでは `doc.translate(ids, dx, dy, opts)` / `doc.resize(id, from, to, opts)` を使う。
- 書き換える属性はエンジンの `_scaleNode`（A §3.3）にならう:

| 要素 | 属性 |
|---|---|
| rect / image / foreignObject / use / 入れ子 svg | x, y, width, height（反転しても幅・高さは正。入れ子 svg の中身は触らない） |
| circle | cx, cy, r（r は縦横の倍率の小さい方。縦横別なら近似の印） |
| ellipse | cx, cy, rx, ry |
| line | x1, y1, x2, y2 |
| text / tspan | x, y（数値の並びも可）, dx, dy |
| polygon / polyline | points |
| path | d（拡大＋移動だけなら命令の種類・相対/絶対を保つ。円弧の半径と回転は楕円の変換として厳密。反転で sweep を反転） |

- 書き換えないもの: `transform` 属性、rect の rx / ry、stroke-width、`slotPoint`・`data-style`・`genfunc-params` などレイアウトの値、defs の中、animate の値。
- g 系は子孫すべてを書き換える。`lcdParts="generate"` は位置が `genfunc-params` で決まるので書き換えず `skipped` に理由を入れる。
- transform を持つ要素: ルート座標系の変換 S を、その要素の座標系の変換 A = CTM⁻¹·S·CTM に直して属性に適用する。**平行移動は常に正確**。A が回転・傾きを含む（回転した要素を縦横別の倍率で拡大する等）場合、四角・円・text は近似し `exact: false`。polygon・line・path は点を変換するので正確。
- `doc.translate` は祖先と子孫を両方指定しても二重に動かさない。

### 5.4 path（`path.ts`）

- `parsePath(d)` → `{ segs: PathSeg[], error? }`。`PathSeg = { cmd, args }`。全命令（M L H V C S Q T A Z の絶対・相対）。省略された命令の繰り返しは1区間ずつに分ける（M の後は L）。円弧のフラグの詰め書き（`a3 3 0 1150 0`）も読む。読めない所で止めて、そこまでの区間とエラーを返す。
- `serializePath(segs)`: `M10 20 L30 40 Z` の形（数値は `fmt`）。
- `normalizePath(segs)`: 絶対座標の M / L / C / Q / A / Z だけにする（S→C は制御点の反射、T→Q も同様、H/V→L）。見た目は変わらない。
- `pathBounds`、`samplePath(segs, perSeg)`（試験・当たり判定用の標本点）、`transformPath(segs, matrix)`。
- 頂点の編集（**正規化済み**の配列を受け取り、新しい配列を返す）:

| 関数 | 内容 |
|---|---|
| `listPathHandles(segs)` | 頂点（`end`）と制御点（C は `c1`・`c2`、Q は `c1`）。円弧は端点だけ |
| `listPathVertices(segs)` | 頂点だけ（入力欄の頂点の表） |
| `movePathHandle(segs, i, role, x, y, moveAttached=true)` | 頂点を動かすと両側の3次曲線の制御点も一緒に動く。閉じた部分パスで始点と最後の頂点が重なっていれば両方動く |
| `insertPathVertex(segs, i, t=0.5)` | 直線・閉じる線は L を挿入。3次・2次曲線は de Casteljau、円弧は角度で分割（形は変わらない） |
| `deletePathVertex(segs, i)` | 途中の頂点は区間ごと削除。始点を消すと次の頂点が始点（M）。頂点が残らない部分パスは丸ごと消す |
| `setSegmentType(segs, i, "L" \| "C")` | 曲線→直線。直線→3次曲線（制御点を 1/3・2/3 に置き見た目は直線のまま）、2次→3次は厳密、円弧→3次曲線の列で近似 |
| `isSubpathClosed` / `setSubpathClosed(segs, i, closed)` | 閉じる・開く（Z の追加・削除） |

UI の流れ: 頂点の編集を始めるとき `normalizePath` した結果を `d` に書き戻し（1コマンド）、以後は上の関数で作った配列を `serializePath` して `doc.setAttribute(id, "d", …, { mergeKey })` する。

### 5.5 polygon / polyline（`points.ts`）

`parsePoints` / `serializePoints`（`x,y x,y`）/ `movePoint` / `insertPointOnEdge(pts, i, closed, at?)`（辺 i の中点に足す。polygon は最後の辺＝最後→先頭）/ `deletePoint`。

## 6. 公開 API（主なもの）

```ts
// 読み込み・書き出し
SvgDocument.parse(text): Result<{ doc: SvgDocument }>
SvgDocument.createNew(viewBox = "0 0 1920 1080"): SvgDocument    // 空の <defs/> だけ
newDocumentText(viewBox?): string
doc.serialize(): string

// ID と参照
doc.rootId; doc.idOf(el); doc.getElement(id): Element | null
doc.kindOf(id); doc.summaryOf(id); doc.getTree(): TreeNode
doc.parentId(id); doc.childIds(id); doc.getAttributes(id); doc.getAttribute(id, name)
doc.isInsideContainer(id)        // 祖先に arrange / slot があるか
doc.getBBox(id): BBoxResult | null
doc.getSource(id): Result<{ source: string }>   // 改行は LF

// 編集（すべて取り消し可。opts.mergeKey でまとめる）
doc.setAttribute(id, name, value | null, opts?): Result
doc.setAttributes(id, { name: value | null }, opts?): Result
doc.setHref(id, value, opts?)                     // href / xlink:href の既存の方
doc.setJsonKey(id, attr, key, value | undefined, opts?): Result
doc.applyPatches(label, patches, opts?)           // 幾何の計算結果など
doc.insertXml(xml, pos: Position, opts?): Result<{ ids: string[] }>
doc.remove(ids, opts?); doc.duplicate(id, opts?): Result<{ id }>
doc.move(id, pos: Position, opts?); doc.reorder(id, index, opts?)
doc.replaceSource(id, xml, opts?): Result<{ id }>
doc.translate(ids, dx, dy, opts?): Result<GeometryReport>
doc.resize(id, fromBox, toBox, opts?): Result<GeometryReport>
doc.transaction(label, fn, opts?); doc.execute(label, (tx) => …, opts?)
doc.undo(); doc.redo(); doc.canUndo(); doc.canRedo(); doc.seal()
doc.subscribe(listener): () => void; doc.version

type Position = { parentId: string; index?: number } | { beforeId: string } | { afterId: string }
// index は「要素の子」の中の番号。move では動かす要素を外した後で数える。省略・範囲外は末尾
type Result<T> = ({ ok: true } & T) | { ok: false; message: string }
interface GeometryReport { exact: boolean; skipped: {id, reason}[]; approximated: {id, reason}[] }

// 種類
classify(el): ElementKind; canPlace(parent, child, insideContainer?): Placement
// ツリー
interface TreeNode { id; summary: ElementSummary; children: TreeNode[] }
interface ElementSummary { tagName; kind; lcdParts?; idAttr?; lcdText?; funcDef?; funcCall?; genfunc?; shadowId?;
                           hasIsDraw; hasVisible; hasTransform; comment? /* 直前の兄弟コメント */ }
suggestLabel(summary): string

// JSON 属性
parseJsonAttr(value); formatJsonAttr(obj) /* {"k": v, "k2": v2} */; updateJsonKey(current, key, value)

// 関数（funcs.ts）
listFuncDefs(doc): FuncDefInfo[]        // { id, name, areaId, area, shadowed }
findFuncDef(doc, name)                  // 同名が複数ならエンジンと同じく後のもの
listFuncCalls(doc); funcAreaOf(def); funcAreaBox(area); funcCanvasBox(doc, defId)
addFuncDef(doc, name, size?): Result<{ id, areaId }>   // svg 末尾、funcArea は (0,0)
renameFuncDef(doc, defId, newName): Result<{ updatedCalls }>  // lcd-funcCall も更新（1コマンド）
deleteFuncDef(doc, defId): Result<{ remainingCalls }>
moveFuncAreaToOrigin(doc, defId): Result<{ dx, dy }>  // 中身ごと平行移動
extractDollarNames(el); extractLocalArgNames(el); funcArgs(doc, defId): { used, local, external }
funcCallGraph(doc); detectCallCycles(doc): string[][]

// 固定画像（staticImage.ts）
createStaticImageXml({ dataUrl, naturalWidth, naturalHeight, x?, y?, keepRatio? }): string
getNaturalSize(el); isKeepRatio(el); naturalSizeAttrs(el); fitRatio(box, ratio, changed); estimateDataUrlBytes(dataUrl)
```

- `createStaticImageXml` は `<image lcdParts="static" href=… x="0" y="0" width height preserveAspectRatio="none" data-keep-ratio="true" data-natural-width data-natural-height />` を返す。`doc.insertXml` で追加する。「元の大きさに戻す」は `doc.setAttributes(id, naturalSizeAttrs(el))`。
- `detectCallCycles` は深さ優先探索の後退辺から循環を求める（自己呼び出しを含む）。循環を含む関数は必ずどれかの循環に現れるが、全ての単純な循環を列挙するものではない。

## 7. 関数の補助の規則

- 定義は「ルート直下の lcd-funcDef を持つ g」。funcArea は定義の直下の `lcdParts="funcArea"`（複数なら最後）。funcArea の無い定義は `areaId: null`（エンジンに登録されない。警告は段階4）。
- 名前の変更: 新しい名前の定義が既にあればエラー。旧名の定義が他にも残る場合は、呼び出しがどちらを指すか曖昧になるので呼び出しは書き換えない。
- `$引数` の抽出: 全属性値から `$` の直後の識別子（`$dispStation.isGray` → `dispStation`）。lcd-arg の左辺（`名前:パス`）で中で宣言した名前は `local`。

## 8. 往復の結果

- `public/samples/` の16件（tokyu / JR_central × ヘッダー1 + ボディ7）を読み込み→保存すると、**文字列として元と完全に一致**する（CRLF・属性の改行・`/>` の前の空白・`'` の引用符・コメントを含む）。DOM の比較（要素・属性名と名前空間と値・順序・コメント・テキスト）も一致。
- XML 宣言・DOCTYPE・ルート前後のコメント・`xlink:href` と `href`・CDATA も保つ（試験あり）。
- 文字列として変わり得るのは、属性を変更した要素の開始タグ（属性の改行や `&gt;` などの書き方が §3.2 の規則になる）と、文字参照（`&#x3000;` などはテキスト中で文字そのものになる）。

## 9. 試験（`npm run test`）

| 試験 | 内容 |
|---|---|
| `roundtrip.test.ts` | サンプル16件の往復（DOM 一致・文字列一致・2回目の保存の安定・ID を書き出さない）、XML 宣言・DOCTYPE・名前空間・CDATA、編集した要素の書き出し規則と取り消しで原文に戻ること、解析エラー |
| `document.test.ts` | 新規文書、ID とツリー、要約、サンプルの種類分け、classify の規則、canPlace、属性の設定・削除と順序の復元、xlink 名前空間、JSON の1キー、mergeKey と seal、transaction、通知、挿入（字下げ）・解析エラー時に変わらないこと、削除・複製・並べ替え・別の親への移動、ソースの取得と置き換え |
| `geometry/path.test.ts` | 全命令の解析・書き出し・エラー、正規化で形が変わらない（標本点の一致）、S/T の反射、範囲（3次・2次・円弧・回転した楕円弧）、アフィン変換（拡大・回転・反転）、頂点の一覧・移動・追加（直線・曲線の分割・円弧・2次・閉じる線）・削除・区間の種類の変更・閉じる/開く |
| `geometry/transform.test.ts` | 各図形と g の範囲、transform の反映、移動（各図形の属性、逆移動で元に戻る、transform を持つ要素、generate / defs を書き換えない、コマンドと取り消し）、拡大縮小（g の子孫、縦横別の倍率、反転、コマンド）、points の編集 |
| `funcs.test.ts` | 定義の一覧・名前から引く・funcArea・サンプルの関数、引数の抽出、循環の検出、追加・名前変更（呼び出しの更新）・削除と取り消し、左上へ移す、固定画像の XML・元の大きさ・縦横比の補助 |

## 10. 後の段階への注意

- **DOM を直接書き換えない**: 表示側（ツリー・キャンバス）は `doc.xml` を読むだけにし、変更は必ず `doc` の操作か `doc.execute` を通す（取り消しが壊れる）。キャンバスに表示する SVG は `serialize()` を解析し直すか `cloneNode` した複製を使う（エンジンの `load()` に渡すときも複製。spec §3）。
- **変更の検知**: `subscribe` / `version` を使う。ツリーは変更のたびに `getTree()` を作り直してよい（サンプル最大で数百要素）。ID は変わらないので、選択・開閉の状態は ID で持つ。
- **ドラッグ**: 動かすたびに前回からの差分を `doc.translate(ids, ddx, ddy, { mergeKey: "drag" })` で渡し、離したら `doc.seal()`。拡大縮小は `doc.resize(id, 現在の範囲, 新しい範囲, { mergeKey })`（毎回 `getBBox` で現在の範囲を取る）。丸め（小数3桁）が積み重なるので、厳密さが要る場合は「取り消してから開始時点からの変換を1回で適用」でもよい。
- **範囲の基準**: `getBBox` と `translate` / `resize` の座標はルートの座標系（viewBox の単位）。キャンバスの拡大縮小の倍率は UI 側で掛ける。path / polygon の頂点ハンドルの座標は要素の座標系なので、祖先や自身に transform がある場合は `ancestorMatrix(el)` と `parseTransform` で変換して表示する。
- **generate**: `translate` / `resize` は generate を書き換えず `skipped` に入れる。group ごと動かしたときに generate だけ残る点を UI で知らせる。
- **入力欄**: `data-style` / `genfunc-params` のキーごとの欄は `parseJsonAttr` で読み、`doc.setJsonKey` で書く（壊れた JSON は `ok: false`。そのときは JSON の直接編集へ誘導）。属性の削除は `setAttribute(id, name, null)`。`href` は `setHref`。
- **追加できる種類**: `canPlace(親の種類, 子の種類, doc.isInsideContainer(親ID))` で `no` を選択肢から外し、`warn` は警告つきで許す。
- **ソース編集**: `getSource` → 編集 → `replaceSource`。`ok: false` の `message`（解析エラー）を表示し、文書は変わらない。ルートはソース編集できない。
- **関数のタブ**: `listFuncDefs` で一覧、`funcCanvasBox` で表示範囲。funcArea の左上が (0,0) でない定義は「左上へ移す」（`moveFuncAreaToOrigin`）を出す。名前の変更は `renameFuncDef`（呼び出しも更新）。
- **自動の一時保存（spec §10）**: `serialize()` の文字列を保存し、復元は `SvgDocument.parse`。履歴と ID は復元されない。
