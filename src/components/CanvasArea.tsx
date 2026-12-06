"use client";
// ============================================================
// 中央のキャンバスの領域（spec.md §6・§6.2）: タブ（本体 | 関数… は段階5）、表示方式の切り替え、キャンバス。
// - 編集: テンプレートをそのまま表示し、クリックで要素を選ぶ（選択枠を重ねる）
// - プレビュー: engineAdapter の描画結果
// - 重ね: プレビューの上に選択枠と操作ハンドル（当たり判定は要素の範囲。段階3）
// 段階3: 要素のドラッグ（移動・拡大縮小・頂点の編集）は canvas/useCanvasInteractions.ts、
//   ハンドルの表示は canvas/HandlesLayer.tsx。整数への丸め・下絵の表示はエディタ上だけの設定（この部品の状態）。
// 段階5: 関数定義ごとのタブ（「＋」で新しい関数）。関数のタブでは funcArea の範囲に少し余白を付けて表示し、
//   その関数定義の中身だけを表示・選択・操作する（FuncTabBar に名前の変更・削除・funcArea・引数と試験値）。
//   呼び出しのダブルクリックで、呼ぶ関数のタブを開く。
// ============================================================
import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { listCanvasTabs, parseViewBox, sameTab, tabKey, tabViewBox, type CanvasMode } from "@/src/editor";
import { useEditorState, useEditorStore } from "@/src/editor/react";
import { LANG_IDS } from "./sampleCatalog";
import CanvasView, { type CanvasApi } from "./canvas/CanvasView";
import EditLayer from "./canvas/EditLayer";
import HandlesLayer from "./canvas/HandlesLayer";
import SelectionLayer from "./canvas/SelectionLayer";
import { isVertexEditable, useCanvasInteractions } from "./canvas/useCanvasInteractions";
import FuncTabBar from "./FuncTabBar";
import NewFuncForm from "./NewFuncForm";
import PreviewCanvas from "./PreviewCanvas";
import { usePreview } from "./usePreview";

const MODES: { id: CanvasMode; label: string; title: string }[] = [
    { id: "edit", label: "編集", title: "テンプレートをそのまま表示（クリックで選択）" },
    { id: "preview", label: "プレビュー", title: "変数リストを流し込んで描画機構で描いた結果" },
    { id: "overlay", label: "重ね", title: "プレビューの上に選択中の要素の枠と操作ハンドルを重ねる（クリックで選択・ドラッグで移動。同じ場所の再クリックで下の要素へ）" },
];

export default function CanvasArea() {
    const store = useEditorStore();
    const state = useEditorState();
    const { doc, docVersion, canvasMode, selection, hidden, locked, activeTab, langId, debug } = state;
    const showPreview = canvasMode !== "edit";
    const preview = usePreview(state, showPreview);
    const rootViewBox = parseViewBox(doc.root.getAttribute("viewBox"));
    // 関数のタブでは funcArea の範囲に少し余白を付けた範囲を表示する（段階5）
    const viewBox = tabViewBox(doc, activeTab, rootViewBox);
    const tabs = listCanvasTabs(doc);
    const funcDefId = activeTab.kind === "func" ? activeTab.defId : null;
    const [newFuncOpen, setNewFuncOpen] = useState(false);
    const { vertexEdit } = state;

    // エディタ上だけの設定（段階3）: 整数への丸め、下絵の表示と不透明度
    const [snap, setSnap] = useState(true);
    const [underlayVisible, setUnderlayVisible] = useState(true);
    const [underlayOpacity, setUnderlayOpacity] = useState(1);
    // キャンバスの座標変換（HandlesLayer が CanvasView の中から入れる）
    const apiRef = useRef<CanvasApi | null>(null);
    const ops = useCanvasInteractions(store, apiRef, snap);
    const { onPointerDownContent, enterVertexEdit } = ops;
    // ドラッグ中は表示範囲を固定する（関数のタブで funcArea を広げると表示範囲が変わり、全体表示し直して
    // ポインターの位置の対応がずれるため。離したら新しい範囲で表示し直す）
    const frozenViewBox = useRef(viewBox);
    if (!ops.dragInfo) frozenViewBox.current = viewBox;
    const stageViewBox = ops.dragInfo ? frozenViewBox.current : viewBox;

    // 頂点の編集は、別の文書を開いた・要素が消えた・選択が変わった・プレビューにしたときに終える
    const docRef = useRef(doc);
    useEffect(() => {
        const opened = docRef.current !== doc;
        docRef.current = doc;
        if (!vertexEdit) return;
        const stale =
            opened ||
            !doc.getElement(vertexEdit.elementId) ||
            selection.length !== 1 ||
            selection[0] !== vertexEdit.elementId ||
            canvasMode === "preview";
        if (stale) store.setVertexEdit(null);
    }, [canvasMode, doc, docVersion, selection, store, vertexEdit]);

    const primary = selection.length === 1 ? selection[0] : null;
    const canVertexEdit = primary !== null && isVertexEditable(doc.getElement(primary)) && canvasMode !== "preview";

    // ダブルクリック: 頂点の編集に入る（polygon / polyline / path）。関数呼び出しなら呼ぶ関数のタブを開く（段階5）
    const onDoubleClick = useCallback(
        (e: ReactMouseEvent) => {
            if (canvasMode === "preview" || (e.target as Element).closest?.("[data-handle], .canvas-toolbar")) return;
            const s = store.getState();
            const id = s.selection.length === 1 ? s.selection[0] : null;
            if (id && s.doc.kindOf(id) === "funcCall") {
                const name = s.doc.getAttribute(id, "lcd-funcCall");
                if (name !== null) store.openFunction(name);
                return;
            }
            if (id && isVertexEditable(s.doc.getElement(id)) && s.vertexEdit?.elementId !== id) enterVertexEdit(id);
        },
        [canvasMode, enterVertexEdit, store],
    );

    const onBackgroundClick = useCallback(
        (e: ReactPointerEvent) => {
            if (canvasMode === "preview" || e.ctrlKey || e.metaKey || e.shiftKey) return;
            store.clearSelection();
        },
        [canvasMode, store],
    );

    const st = preview.status;
    return (
        <div className="canvas-area">
            <div className="canvas-bar">
                <div className="tabs" role="tablist" data-testid="canvas-tabs">
                    {tabs.map((t) => (
                        <button
                            key={t.key}
                            type="button"
                            role="tab"
                            aria-selected={sameTab(t.tab, activeTab)}
                            className={[sameTab(t.tab, activeTab) ? "active" : "", t.tab.kind === "func" ? "func-tab" : ""].join(" ").trim() || undefined}
                            onClick={() => store.setActiveTab(t.tab)}
                            data-testid={t.tab.kind === "main" ? "tab-main" : "tab-func"}
                            data-func={t.tab.kind === "func" ? t.label : undefined}
                            title={
                                t.tab.kind === "main"
                                    ? "本体（関数定義を除く）"
                                    : `関数 ${t.label}${t.offOrigin ? "（funcArea の左上が (0, 0) ではありません）" : ""}${t.noArea ? "（funcArea がありません）" : ""}${t.shadowed ? "（同じ名前の定義が後にあるため使われません）" : ""}`
                            }
                        >
                            {t.tab.kind === "func" && <span className="tab-func-mark">ƒ</span>}
                            {t.label}
                            {(t.offOrigin || t.noArea || t.shadowed) && (
                                <span className="tab-warn" data-testid="tab-warn">
                                    !
                                </span>
                            )}
                        </button>
                    ))}
                    <span className="add-wrap">
                        <button type="button" className="tab-add" onClick={() => setNewFuncOpen((v) => !v)} title="新しい関数を作る" data-testid="tab-add" aria-expanded={newFuncOpen}>
                            ＋
                        </button>
                        {newFuncOpen && <NewFuncForm onDone={() => setNewFuncOpen(false)} />}
                    </span>
                </div>
                <div className="seg-buttons" role="group" aria-label="表示方式">
                    {MODES.map((m) => (
                        <button
                            key={m.id}
                            type="button"
                            className={canvasMode === m.id ? "active" : undefined}
                            aria-pressed={canvasMode === m.id}
                            title={m.title}
                            onClick={() => store.setCanvasMode(m.id)}
                            data-testid={`mode-${m.id}`}
                        >
                            {m.label}
                        </button>
                    ))}
                </div>
                {showPreview && (
                    <>
                        <span className="seg-buttons" role="group" aria-label="言語">
                            言語
                            {LANG_IDS.map((l) => (
                                <button key={l} type="button" className={l === langId ? "active" : undefined} aria-pressed={l === langId} onClick={() => store.setLangId(l)}>
                                    {l}
                                </button>
                            ))}
                        </span>
                        <label className="check">
                            <input type="checkbox" checked={debug} onChange={(e) => store.setDebug(e.target.checked)} /> デバッグ枠
                        </label>
                    </>
                )}
                {canvasMode !== "preview" && (
                    <span className="canvas-opts">
                        <button
                            type="button"
                            className={vertexEdit ? "active" : undefined}
                            aria-pressed={!!vertexEdit}
                            disabled={!canVertexEdit && !vertexEdit}
                            title="polygon / polyline / path の頂点を編集する（要素のダブルクリックでも。Esc か要素の外のクリックで終わる）"
                            onClick={() => (vertexEdit ? store.setVertexEdit(null) : primary && enterVertexEdit(primary))}
                            data-testid="vertex-edit-toggle"
                        >
                            頂点を編集
                        </button>
                        <label className="check" title="ドラッグの位置・大きさを整数に丸める">
                            <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} data-testid="snap-toggle" /> 整数に丸める
                        </label>
                        {canvasMode === "edit" && (
                            <>
                                <label className="check" title="下絵（lcdParts の無い要素）の表示。エディタ上だけ">
                                    <input type="checkbox" checked={underlayVisible} onChange={(e) => setUnderlayVisible(e.target.checked)} data-testid="underlay-toggle" /> 下絵
                                </label>
                                <input
                                    type="range"
                                    min={0}
                                    max={1}
                                    step={0.05}
                                    value={underlayOpacity}
                                    disabled={!underlayVisible}
                                    onChange={(e) => setUnderlayOpacity(Number(e.target.value))}
                                    title={`下絵の不透明度（${Math.round(underlayOpacity * 100)}%）`}
                                    aria-label="下絵の不透明度"
                                    data-testid="underlay-opacity"
                                />
                            </>
                        )}
                    </span>
                )}
                <span className="preview-status" data-testid="preview-status" data-state={showPreview ? st.kind : "off"} data-version={preview.renderedVersion ?? ""}>
                    {showPreview && st.kind === "loading" && "描画中…"}
                    {showPreview && st.kind === "ok" && (
                        <>
                            描画済み（要素 <span data-testid="element-count">{st.elementCount}</span> 個、{st.ms} ms）
                        </>
                    )}
                    {showPreview && st.kind === "error" && <span className="error">プレビューのエラー</span>}
                </span>
            </div>
            {funcDefId && <FuncTabBar key={funcDefId} defId={funcDefId} />}
            {showPreview && preview.notice && (
                <div className="preview-notice note-info" data-testid="preview-notice">
                    {preview.notice}
                </div>
            )}
            {showPreview && hidden.size > 0 && (
                <div className="preview-notice muted small" data-testid="preview-hidden-note">
                    エディタ上の非表示（{hidden.size} 個）はプレビューには反映されません（SVG の描画に影響しない、エディタだけの状態のため）。
                </div>
            )}
            <div className="canvas-host" onDoubleClick={onDoubleClick}>
                <CanvasView
                    viewBox={stageViewBox}
                    fitKey={`${state.fileName}|${tabKey(activeTab)}`}
                    background={showPreview && !funcDefId ? "black" : "checker"}
                    onPointerDownContent={onPointerDownContent}
                    onBackgroundClick={onBackgroundClick}
                    overlay={
                        canvasMode !== "preview" ? (
                            <>
                                <SelectionLayer doc={doc} docVersion={docVersion} selection={selection} />
                                <HandlesLayer
                                    doc={doc}
                                    docVersion={docVersion}
                                    selection={selection}
                                    locked={locked}
                                    hidden={hidden}
                                    vertexEdit={vertexEdit}
                                    apiRef={apiRef}
                                    dragInfo={ops.dragInfo}
                                    onBoxHandleDown={ops.onBoxHandleDown}
                                    onVertexDown={ops.onVertexDown}
                                    onMidDown={ops.onMidDown}
                                />
                            </>
                        ) : null
                    }
                >
                    {showPreview && (
                        <div className={`canvas-layer preview-layer${funcDefId ? " func-preview" : ""}`}>
                            <PreviewCanvas fragment={preview.fragment} viewBox={preview.viewBox} />
                        </div>
                    )}
                    {canvasMode === "edit" && (
                        <EditLayer
                            doc={doc}
                            docVersion={docVersion}
                            hidden={hidden}
                            viewBox={stageViewBox}
                            showFuncDefs={activeTab.kind === "func"}
                            scopeDefId={funcDefId}
                            decorate
                            underlayVisible={underlayVisible}
                            underlayOpacity={underlayOpacity}
                        />
                    )}
                </CanvasView>
                {showPreview && st.kind === "error" && (
                    <div className="preview-error" data-testid="preview-error">
                        <strong>プレビューを描けません</strong>
                        <pre>{st.message}</pre>
                    </div>
                )}
                {showPreview && preview.langError && <div className="preview-error">言語切替のエラー: {preview.langError}</div>}
            </div>
        </div>
    );
}
