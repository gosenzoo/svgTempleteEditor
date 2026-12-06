// ============================================================
// キャンバスのキー操作（段階3。spec.md §6.2「矢印キーで1単位ずつ移動」・頂点の編集）。React に依存しない。
// Editor.tsx のキー操作から、入力欄の外で押されたときに呼ぶ。処理したら true（呼び出し側が preventDefault）。
//   矢印 / Shift+矢印: 選択中の要素を 1 / 10 単位動かす（頂点の編集中で頂点を選んでいれば、その頂点）
//   Delete: 頂点の編集中で頂点を選んでいれば、その頂点を消す（要素は消さない）
//   Esc: 頂点の編集中なら編集を終える（選択は残す）
// ============================================================
import { arrowDelta, filterMovable } from "./canvasOps";
import { geometryNotice } from "./geometryDrag";
import type { EditorStore } from "./store";
import { deleteVertex, modelAttrs, nudgeHandle, readVertexModel } from "./vertexModel";

/** キーの情報（KeyboardEvent の一部） */
export interface CanvasKeyEvent {
    key: string;
    shiftKey: boolean;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
}

export function handleCanvasKey(store: EditorStore, e: CanvasKeyEvent): boolean {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const s = store.getState();
    const { doc, vertexEdit } = s;
    // プレビューだけの表示では操作しない
    if (s.canvasMode === "preview") return false;

    const delta = arrowDelta(e.key, e.shiftKey);
    if (delta) {
        // 頂点の編集中で頂点を選んでいれば、その頂点を動かす
        if (vertexEdit?.selected) {
            const el = doc.getElement(vertexEdit.elementId);
            const r = el ? readVertexModel(el) : null;
            if (!r || !r.ok) return true;
            const { index, role } = vertexEdit.selected;
            const next = nudgeHandle(r.model, index, role, delta.dx, delta.dy);
            doc.setAttributes(vertexEdit.elementId, modelAttrs(next));
            return true;
        }
        const { ids, excluded } = filterMovable(doc, s.selection, s.locked, s.hidden);
        if (ids.length === 0) {
            if (excluded.length > 0) store.notify("info", `動かせません（${excluded[0].reason}）`);
            return s.selection.length > 0;
        }
        const r = doc.translate(ids, delta.dx, delta.dy);
        if (r.ok) {
            const msg = geometryNotice(r);
            if (msg) store.notify("warning", msg);
        } else store.notify("error", r.message);
        return true;
    }

    if (e.key === "Delete" && vertexEdit?.selected) {
        const el = doc.getElement(vertexEdit.elementId);
        const r = el ? readVertexModel(el) : null;
        if (!r || !r.ok) return true;
        if (vertexEdit.selected.role !== "end") {
            store.notify("info", "制御点は消せません（区間の種類は入力欄で直線に変えられます）");
            return true;
        }
        const d = deleteVertex(r.model, vertexEdit.selected.index);
        if (!d.ok) {
            store.notify("warning", d.message);
            return true;
        }
        doc.setAttributes(vertexEdit.elementId, modelAttrs(d.model));
        store.setVertexEdit({ elementId: vertexEdit.elementId, selected: null });
        return true;
    }

    if (e.key === "Escape" && vertexEdit) {
        store.setVertexEdit(null);
        return true;
    }
    return false;
}
